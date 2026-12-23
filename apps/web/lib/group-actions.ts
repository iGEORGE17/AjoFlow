import type { ApiPlan } from "./membership";
import { apiSend } from "./money-actions";
import type { ApiGroup } from "./workspace-data";

// Changes organizers make to a circle: its details and status, its members
// and its contribution plan.

export type GroupStatus = ApiGroup["status"];

export function updateGroup(
  groupId: string,
  changes: Partial<{
    name: string;
    description: string;
    maxMembers: number;
    paymentMethod: "cash" | "bank_transfer" | "both";
    status: GroupStatus;
    startDate: string;
    endDate: string;
  }>,
) {
  return apiSend<ApiGroup>(`groups/${encodeURIComponent(groupId)}`, "PATCH", changes);
}

export function archiveGroup(groupId: string) {
  return apiSend<ApiGroup>(`groups/${encodeURIComponent(groupId)}/archive`, "POST", {});
}

/** Ends a membership. What the member already owes stays owed. */
export function removeMember(groupId: string, membershipId: string) {
  return apiSend<{ id: string; cancelledDues: number; cancelledPayouts: number }>(
    `groups/${encodeURIComponent(groupId)}/members/${encodeURIComponent(membershipId)}`,
    "DELETE",
  );
}

export function updatePlan(planId: string, changes: { amountKobo?: number; gracePeriodDays?: number }) {
  return apiSend<ApiPlan>(`contribution-plans/${encodeURIComponent(planId)}`, "PATCH", changes);
}

export function createPlan(
  groupId: string,
  plan: { amountKobo: number; frequency: ApiPlan["frequency"]; startDate: string; dueDay: number; gracePeriodDays: number },
) {
  return apiSend<ApiPlan>(`groups/${encodeURIComponent(groupId)}/contribution-plans`, "POST", plan);
}
