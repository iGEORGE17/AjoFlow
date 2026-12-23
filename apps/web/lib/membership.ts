import {
  apiGet,
  hasFallenDue,
  koboToNaira,
  type ApiContribution,
  type ApiDue,
  type ApiMember,
  type ApiPayoutSchedule,
} from "./workspace-data";

/**
 * A member's own view of one group they joined. The API returns only the
 * signed-in member's own dues, contributions and payout slots to members who
 * are not staff of the group's business, so every figure here is theirs.
 */

export type ApiPlan = {
  id: string;
  amountKobo: string;
  frequency: "daily" | "weekly" | "biweekly" | "monthly" | "custom";
  startDate: string;
  /** Day of the month monthly contributions fall due. */
  dueDay?: number;
  gracePeriodDays?: number;
  status: "active" | "paused" | "cancelled";
  createdAt: string;
};

export type MembershipData = {
  plan: ApiPlan | null;
  members: ApiMember[];
  dues: ApiDue[];
  contributions: ApiContribution[];
  payoutSchedules: ApiPayoutSchedule[];
};

export async function loadMembershipData(groupId: string): Promise<MembershipData> {
  const id = encodeURIComponent(groupId);
  const [plans, members, dues, contributions, payoutSchedules] = await Promise.all([
    apiGet<ApiPlan[]>(`groups/${id}/contribution-plans`),
    apiGet<ApiMember[]>(`groups/${id}/members`),
    apiGet<ApiDue[]>(`groups/${id}/dues`),
    apiGet<ApiContribution[]>(`contributions?groupId=${id}`),
    apiGet<ApiPayoutSchedule[]>(`groups/${id}/payout-schedules`),
  ]);
  // Plans come newest first; the newest active plan is the one in force.
  const plan = plans.find((item) => item.status === "active") ?? plans[0] ?? null;
  return { plan, members, dues, contributions, payoutSchedules };
}

const openDueStatuses: ApiDue["status"][] = ["pending", "partially_paid", "overdue"];
const upcomingPayoutStatuses: ApiPayoutSchedule["status"][] = ["scheduled", "due", "delayed"];

export type MembershipSummary = {
  /** Sum of confirmed contributions, in naira. */
  totalContributed: number;
  /** How many confirmed contributions the member made. */
  confirmedPayments: number;
  /** What the member still owes on open dues, in naira. */
  outstanding: number;
  overdueDues: ApiDue[];
  /** What the member's dues add up to, waived and cancelled ones left out. */
  totalExpected: number;
  /** The member's next payout slot, or their latest one when none is upcoming. */
  payout: ApiPayoutSchedule | null;
  hasDues: boolean;
};

/** Confirmed naira paid toward each due, keyed by due ID. */
export function paidByDue(data: MembershipData, userId: string): Map<string, number> {
  const paid = new Map<string, number>();
  for (const record of data.contributions) {
    if (record.status !== "confirmed" || record.member.id !== userId || !record.due) continue;
    paid.set(record.due.id, (paid.get(record.due.id) ?? 0) + koboToNaira(record.amountKobo));
  }
  return paid;
}

export function summarizeMembership(data: MembershipData, userId: string): MembershipSummary {
  const dues = data.dues.filter((due) => due.member.id === userId);
  const dueNow = dues.filter((due) => hasFallenDue(due));
  const confirmed = data.contributions.filter(
    (record) => record.member.id === userId && record.status === "confirmed",
  );
  const paid = paidByDue(data, userId);
  const outstanding = dueNow
    .filter((due) => openDueStatuses.includes(due.status))
    .reduce((sum, due) => sum + Math.max(koboToNaira(due.expectedAmountKobo) - (paid.get(due.id) ?? 0), 0), 0);
  const slots = data.payoutSchedules
    .filter((schedule) => schedule.member.id === userId && schedule.status !== "cancelled")
    .sort((left, right) => left.scheduledDate.localeCompare(right.scheduledDate));
  return {
    totalContributed: confirmed.reduce((sum, record) => sum + koboToNaira(record.amountKobo), 0),
    confirmedPayments: confirmed.length,
    outstanding,
    overdueDues: dues.filter((due) => due.status === "overdue"),
    totalExpected: dueNow
      .filter((due) => due.status !== "waived" && due.status !== "cancelled")
      .reduce((sum, due) => sum + koboToNaira(due.expectedAmountKobo), 0),
    payout: slots.find((schedule) => upcomingPayoutStatuses.includes(schedule.status)) ?? slots.at(-1) ?? null,
    hasDues: dues.length > 0,
  };
}

export const frequencyLabels: Record<ApiPlan["frequency"], string> = {
  daily: "daily",
  weekly: "weekly",
  biweekly: "every 2 weeks",
  monthly: "monthly",
  custom: "custom schedule",
};

/** The word for one contribution period of a plan, such as "Week". */
export const periodUnits: Record<string, string> = {
  daily: "Day",
  weekly: "Week",
  biweekly: "Fortnight",
  monthly: "Month",
  custom: "Period",
};

export const paymentMethodLabels: Record<ApiContribution["paymentMethod"], string> = {
  cash: "Cash",
  bank_transfer: "Bank transfer",
  other: "Other",
};

export const money = (amount: number) => new Intl.NumberFormat("en-NG", {
  style: "currency",
  currency: "NGN",
  maximumFractionDigits: 0,
}).format(amount);
