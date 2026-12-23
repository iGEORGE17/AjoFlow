import { randomUUID } from "node:crypto";
import { and, eq, gte, inArray, lt, max } from "drizzle-orm";
import type { DbExecutor } from "../database/database.module.js";
import { contributionDues, contributionPlans, groupMembers, groups } from "../database/schema.js";
import { addDays, nextDueDate, planPeriods, todayInLagos } from "./next-due-date.js";

// Creates the dues each member owes as a plan's periods come round, and marks
// unpaid ones overdue once their grace period has passed.
//
// It runs before dues are read (and when members join or a plan is created),
// so nothing has to be scheduled: the figures are right whenever someone
// looks. Running it again, or twice at once, adds nothing: dues are unique per
// plan, member and period.

/**
 * Dues are created this many days before they fall due, for reminders. The
 * next due is always created, however far off, so members can see it.
 */
export const DUES_CREATED_AHEAD_DAYS = 7;
const INSERT_BATCH = 500;

export async function syncDues(
  db: DbExecutor,
  groupIds: string[],
  options: {
    memberId?: string;
    today?: string;
    /**
     * Dues falling before this date are created already waived: used when a
     * paused circle reopens, so its members don't owe for the paused periods.
     */
    waiveBefore?: string;
  } = {},
): Promise<void> {
  const ids = [...new Set(groupIds)];
  if (ids.length === 0) return;
  const today = options.today ?? todayInLagos();
  const until = addDays(today, DUES_CREATED_AHEAD_DAYS);

  // Only running circles collect dues: a paused, draft or archived circle, or
  // a paused plan, gets no new ones.
  const plans = await db
    .select({
      id: contributionPlans.id,
      groupId: contributionPlans.groupId,
      amountKobo: contributionPlans.amountKobo,
      frequency: contributionPlans.frequency,
      startDate: contributionPlans.startDate,
      dueDay: contributionPlans.dueDay,
      gracePeriodDays: contributionPlans.gracePeriodDays,
      createdAt: contributionPlans.createdAt,
      groupEndDate: groups.endDate,
    })
    .from(contributionPlans)
    .innerJoin(groups, eq(groups.id, contributionPlans.groupId))
    .where(
      and(
        inArray(contributionPlans.groupId, ids),
        eq(contributionPlans.status, "active"),
        eq(groups.status, "active"),
      ),
    );
  if (plans.length === 0) return;

  const planGroupIds = [...new Set(plans.map((plan) => plan.groupId))];
  const planIds = plans.map((plan) => plan.id);
  const [members, latest] = await Promise.all([
    db
      .select({ groupId: groupMembers.groupId, userId: groupMembers.userId, joinedAt: groupMembers.joinedAt })
      .from(groupMembers)
      .where(
        and(
          inArray(groupMembers.groupId, planGroupIds),
          eq(groupMembers.status, "active"),
          options.memberId ? eq(groupMembers.userId, options.memberId) : undefined,
        ),
      ),
    // Each member's latest due per plan: only later periods can be missing.
    db
      .select({
        planId: contributionDues.planId,
        memberId: contributionDues.memberId,
        lastPeriodStart: max(contributionDues.periodStart),
      })
      .from(contributionDues)
      .where(
        and(
          inArray(contributionDues.planId, planIds),
          options.memberId ? eq(contributionDues.memberId, options.memberId) : undefined,
        ),
      )
      .groupBy(contributionDues.planId, contributionDues.memberId),
  ]);
  const lastPeriod = new Map(latest.map((row) => [`${row.planId}|${row.memberId}`, row.lastPeriodStart]));

  const missing: (typeof contributionDues.$inferInsert)[] = [];
  for (const plan of plans) {
    const next = nextDueDate(plan, today);
    const ahead = next && next > until ? next : until;
    const last = plan.groupEndDate && plan.groupEndDate < ahead ? plan.groupEndDate : ahead;
    const periods = planPeriods(plan, last);
    if (periods.length === 0) continue;
    for (const member of members) {
      if (member.groupId !== plan.groupId) continue;
      // Members already in the circle when the plan was set up owe from its
      // start. Anyone who joins later owes from the day they joined.
      const owesFrom = member.joinedAt <= plan.createdAt ? plan.startDate : todayInLagos(member.joinedAt);
      const after = lastPeriod.get(`${plan.id}|${member.userId}`);
      for (const period of periods) {
        if (period.dueDate < owesFrom || (after && period.periodStart <= after)) continue;
        missing.push({
          id: randomUUID(),
          groupId: plan.groupId,
          planId: plan.id,
          memberId: member.userId,
          periodStart: period.periodStart,
          dueDate: period.dueDate,
          expectedAmountKobo: plan.amountKobo,
          status: options.waiveBefore && period.dueDate < options.waiveBefore
            ? "waived"
            : addDays(period.dueDate, plan.gracePeriodDays) < today ? "overdue" : "pending",
        });
      }
    }
  }
  for (let index = 0; index < missing.length; index += INSERT_BATCH) {
    await db
      .insert(contributionDues)
      .values(missing.slice(index, index + INSERT_BATCH))
      .onConflictDoNothing();
  }

  // Unpaid dues past their grace period are overdue, and ones back inside it
  // (after the grace period was lengthened) are pending again. Part-paid dues
  // keep their status, which says more.
  for (const plan of plans) {
    const graceEnds = addDays(today, -plan.gracePeriodDays);
    const member = options.memberId ? eq(contributionDues.memberId, options.memberId) : undefined;
    await db
      .update(contributionDues)
      .set({ status: "overdue" })
      .where(and(eq(contributionDues.planId, plan.id), eq(contributionDues.status, "pending"), lt(contributionDues.dueDate, graceEnds), member));
    await db
      .update(contributionDues)
      .set({ status: "pending" })
      .where(and(eq(contributionDues.planId, plan.id), eq(contributionDues.status, "overdue"), gte(contributionDues.dueDate, graceEnds), member));
  }
}
