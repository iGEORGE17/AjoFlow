import { apiFetch } from "./api-fetch";
import { apiGet, todayInLagos } from "./workspace-data";

// Writes that move money: recording and reversing contributions, setting up
// payout slots and recording payouts. Payments and payouts carry an
// Idempotency-Key, so a retried request never records twice.

export type BusinessRole = "owner" | "admin" | "staff" | "viewer";
export type PaymentMethod = "cash" | "bank_transfer" | "other";

export const paymentMethodOptions: Array<{ value: PaymentMethod; label: string }> = [
  { value: "bank_transfer", label: "Bank transfer" },
  { value: "cash", label: "Cash" },
  { value: "other", label: "Other" },
];

/** The user's role in each business they belong to, by business id. */
export async function loadBusinessRoles(): Promise<Map<string, BusinessRole>> {
  const businesses = await apiGet<Array<{ id: string; membershipRole: BusinessRole }>>("businesses");
  return new Map(businesses.map((business) => [business.id, business.membershipRole]));
}

/** Owners, admins and staff record payments and payouts. */
export const canRecord = (role: BusinessRole | undefined) => role === "owner" || role === "admin" || role === "staff";
/** Only owners and admins reverse payments. */
export const canReverse = (role: BusinessRole | undefined) => role === "owner" || role === "admin";

type ApiResult<T> = { success?: boolean; data?: T; error?: { message?: string } };

/** Sends a write to the API and returns its data, or throws its error message. */
export async function apiSend<T>(path: string, method: "POST" | "PUT" | "PATCH" | "DELETE", body?: unknown, headers?: Record<string, string>): Promise<T> {
  const response = await apiFetch(`/api/v1/${path}`, {
    method,
    headers: { "Content-Type": "application/json", ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const result = (await response.json().catch(() => ({}))) as ApiResult<T>;
  if (!response.ok || result.success !== true || result.data === undefined) {
    throw new Error(result.error?.message ?? `Request failed with HTTP ${response.status}`);
  }
  return result.data;
}

/** Naira typed by a person, as whole kobo; null when it isn't a positive amount. */
export function nairaToKobo(value: string): number | null {
  const amount = Number(value.replace(/[,\s₦]/g, ""));
  if (!Number.isFinite(amount) || amount <= 0) return null;
  return Math.round(amount * 100);
}

/** A payment made on `date`: midday in Lagos, or now for today's payments. */
function recordedAtFor(date: string): string | undefined {
  return date === todayInLagos() ? undefined : `${date}T12:00:00+01:00`;
}

export function newIdempotencyKey(): string {
  return crypto.randomUUID();
}

export function recordContribution(
  input: {
    groupId: string;
    /** The group membership id, not the user id. */
    memberId: string;
    dueId?: string;
    amountKobo: number;
    paymentMethod: PaymentMethod;
    reference?: string;
    notes?: string;
    date: string;
  },
  idempotencyKey: string,
) {
  const { date, ...body } = input;
  return apiSend<{ id: string }>("contributions", "POST", { ...body, recordedAt: recordedAtFor(date) }, { "Idempotency-Key": idempotencyKey });
}

export function reverseContribution(contributionId: string, reason?: string) {
  return apiSend<{ id: string; status: string }>(`contributions/${encodeURIComponent(contributionId)}/reverse`, "POST", { reason: reason || undefined });
}

export function createPayoutSchedule(
  groupId: string,
  input: { memberId: string; payoutPosition: number; scheduledDate: string; expectedAmountKobo: number },
) {
  return apiSend<{ id: string }>(`groups/${encodeURIComponent(groupId)}/payout-schedules`, "POST", input);
}

export function updatePayoutSchedule(
  scheduleId: string,
  changes: { payoutPosition?: number; scheduledDate?: string; expectedAmountKobo?: number; status?: "scheduled" | "cancelled" },
) {
  return apiSend<{ id: string }>(`payout-schedules/${encodeURIComponent(scheduleId)}`, "PATCH", changes);
}

export function recordPayout(
  scheduleId: string,
  input: { amountKobo: number; paymentDate: string; paymentMethod: PaymentMethod; reference?: string; notes?: string },
  idempotencyKey: string,
) {
  return apiSend<{ id: string }>(`payout-schedules/${encodeURIComponent(scheduleId)}/record`, "POST", input, { "Idempotency-Key": idempotencyKey });
}
