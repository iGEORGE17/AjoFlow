import { apiFetch } from "./api-fetch";

export type ApiGroup = {
  id: string;
  name: string;
  description: string | null;
  groupType: "rotational_ajo" | "fixed_savings" | "general_contribution" | "cooperative";
  status: "draft" | "active" | "paused" | "completed" | "archived";
  startDate: string | null;
  endDate: string | null;
  createdAt: string;
  maxMembers?: number;
  paymentMethod?: "cash" | "bank_transfer" | "both";
  business: { id: string; name: string };
  inviteCode?: string;
  /** True when the signed-in user created this group. */
  createdByMe?: boolean;
  createdBy?: { fullName: string } | null;
};

export type ApiMember = {
  id: string;
  role: "member" | "organizer";
  status: "invited" | "active" | "suspended" | "left" | "removed";
  joinedAt: string;
  user: { id: string; fullName: string; email: string | null; phone: string | null };
};

export type ApiDue = {
  id: string;
  group: { id: string; name: string };
  plan: { id: string; amountKobo: string; frequency: string };
  member: { id: string; fullName: string; email: string | null; phone: string | null };
  periodStart: string;
  dueDate: string;
  expectedAmountKobo: string;
  status: "pending" | "partially_paid" | "paid" | "overdue" | "waived" | "cancelled";
};

export type ApiContribution = {
  id: string;
  group: { id: string; name: string };
  member: { id: string; fullName: string; email: string | null; phone: string | null };
  due: { id: string } | null;
  amountKobo: string;
  paymentMethod: "cash" | "bank_transfer" | "other";
  reference: string | null;
  notes: string | null;
  recordedAt: string;
  status: "confirmed" | "reversed";
};

export type ApiPayoutSchedule = {
  id: string;
  group: { id: string; name: string };
  member: { id: string; fullName: string; email: string | null; phone: string | null };
  payoutPosition: number;
  scheduledDate: string;
  expectedAmountKobo: string;
  status: "scheduled" | "due" | "paid" | "delayed" | "cancelled";
};

export type ApiPayoutRecord = {
  id: string;
  schedule: ApiPayoutSchedule;
  amountKobo: string;
  paymentDate: string;
  paymentMethod: "cash" | "bank_transfer" | "other";
  reference: string | null;
  notes: string | null;
  recordedBy: { id: string; fullName: string };
  status: "recorded";
};

export type GroupData = {
  group: ApiGroup;
  members: ApiMember[];
  dues: ApiDue[];
  contributions: ApiContribution[];
  payoutSchedules: ApiPayoutSchedule[];
  payoutRecords: ApiPayoutRecord[];
};

type ApiResponse<T> = {
  success?: boolean;
  data?: T;
  error?: { message?: string };
};

export async function apiGet<T>(path: string): Promise<T> {
  const response = await apiFetch(`/api/v1/${path}`, {
    cache: "no-store",
    credentials: "same-origin",
  });
  const result = (await response.json()) as ApiResponse<T>;
  if (!response.ok || result.success !== true || result.data === undefined) {
    throw new Error(
      result.error?.message ?? `Request failed with HTTP ${response.status}`,
    );
  }
  return result.data;
}

export async function loadWorkspaceData(): Promise<GroupData[]> {
  const groups = await apiGet<ApiGroup[]>("groups");
  return Promise.all(
    groups.map(async (group) => {
      const groupId = encodeURIComponent(group.id);
      const [members, dues, contributions, payoutSchedules, payoutRecords] =
        await Promise.all([
          apiGet<ApiMember[]>(`groups/${groupId}/members`),
          apiGet<ApiDue[]>(`groups/${groupId}/dues`),
          apiGet<ApiContribution[]>(`contributions?groupId=${groupId}`),
          apiGet<ApiPayoutSchedule[]>(`groups/${groupId}/payout-schedules`),
          apiGet<ApiPayoutRecord[]>(`payout-records?groupId=${groupId}`),
        ]);
      return {
        group,
        members,
        dues,
        contributions,
        // The schedules endpoint doesn't nest the circle; pages expect it.
        payoutSchedules: payoutSchedules.map((schedule) => ({
          ...schedule,
          group: schedule.group ?? { id: group.id, name: group.name },
        })),
        payoutRecords,
      };
    }),
  );
}

/** Today's date where AjoFlow's circles are (Nigeria), as YYYY-MM-DD. */
export function todayInLagos(now: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Lagos" }).format(now);
}

/**
 * Whether a due has fallen due by today. The server creates dues up to a week
 * ahead (and always the next one) so members can see what's coming; those
 * aren't owed yet and don't count towards outstanding balances.
 */
export function hasFallenDue(due: { dueDate: string }, today: string = todayInLagos()): boolean {
  return due.dueDate.slice(0, 10) <= today;
}

export function koboToNaira(value: string | number): number {
  const amount = Number(value);
  return Number.isFinite(amount) ? amount / 100 : 0;
}

export function formatDate(value: string): string {
  if (!value) return "Not set";
  return new Intl.DateTimeFormat("en-NG", { dateStyle: "medium" }).format(
    new Date(`${value.slice(0, 10)}T12:00:00`),
  );
}
