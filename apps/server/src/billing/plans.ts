import { ConflictException, ForbiddenException } from "@nestjs/common";
import { and, eq, inArray, ne } from "drizzle-orm";
import type { DbExecutor } from "../database/database.module.js";
import { businesses, groupMembers, groups } from "../database/schema.js";

// Workspace plans: what each costs and what it allows. A business's plan
// applies to every circle in it.

export type PlanId = "starter" | "professional" | "business";
export type PaidPlanId = Exclude<PlanId, "starter">;

export interface PlanDefinition {
  id: PlanId;
  name: string;
  /** Price for one month, in kobo. */
  priceKobo: number;
  /** Circles that can be running (active or paused) at once; null for no limit. */
  maxRunningCircles: number | null;
  /** Active members one circle can have. */
  maxMembersPerCircle: number;
}

export const PLANS: Record<PlanId, PlanDefinition> = {
  starter: { id: "starter", name: "Starter", priceKobo: 0, maxRunningCircles: 1, maxMembersPerCircle: 10 },
  professional: { id: "professional", name: "Professional", priceKobo: 250_000, maxRunningCircles: 5, maxMembersPerCircle: 100 },
  business: { id: "business", name: "Business", priceKobo: 600_000, maxRunningCircles: null, maxMembersPerCircle: 500 },
};
export const PLAN_ORDER: PlanId[] = ["starter", "professional", "business"];

/** Circles in these statuses count towards the running-circle limit. */
export const RUNNING_STATUSES = ["active", "paused"] as const;

/** The plan in force: a paid plan lapses to Starter once it expires. */
export function effectivePlan(business: { plan: PlanId; planExpiresAt: Date | null }, now = new Date()): PlanDefinition {
  if (business.plan !== "starter" && business.planExpiresAt && business.planExpiresAt > now) return PLANS[business.plan];
  return PLANS.starter;
}

async function planOf(db: DbExecutor, businessId: string): Promise<PlanDefinition> {
  const [business] = await db
    .select({ plan: businesses.plan, planExpiresAt: businesses.planExpiresAt })
    .from(businesses)
    .where(eq(businesses.id, businessId));
  return business ? effectivePlan(business) : PLANS.starter;
}

/**
 * Refuses to start running another circle beyond the plan's limit. Circles
 * already running beyond it (from before a plan lapsed) are left alone.
 */
export async function assertCanRunAnotherCircle(db: DbExecutor, businessId: string, exceptGroupId?: string): Promise<void> {
  const plan = await planOf(db, businessId);
  if (plan.maxRunningCircles === null) return;
  const running = await db.$count(
    groups,
    and(
      eq(groups.businessId, businessId),
      inArray(groups.status, [...RUNNING_STATUSES]),
      exceptGroupId ? ne(groups.id, exceptGroupId) : undefined,
    ),
  );
  if (running >= plan.maxRunningCircles) {
    throw new ForbiddenException({
      code: "PLAN_CIRCLE_LIMIT",
      message: `The ${plan.name} plan allows ${plan.maxRunningCircles} running circle${plan.maxRunningCircles === 1 ? "" : "s"}. Upgrade your plan, or complete or archive a circle first.`,
    });
  }
}

/** The most active members a circle can have: its own limit or its plan's, whichever is lower. */
export async function memberCapacity(db: DbExecutor, group: { businessId: string; maxMembers: number }) {
  const plan = await planOf(db, group.businessId);
  return { plan, capacity: Math.min(group.maxMembers, plan.maxMembersPerCircle) };
}

/** Refuses another member once a circle is full, by its own limit or its plan's. */
export async function assertCircleHasRoom(db: DbExecutor, group: { id: string; businessId: string; maxMembers: number }): Promise<void> {
  const { plan, capacity } = await memberCapacity(db, group);
  const active = await db.$count(groupMembers, and(eq(groupMembers.groupId, group.id), eq(groupMembers.status, "active")));
  if (active < capacity) return;
  if (capacity < group.maxMembers) {
    throw new ConflictException({
      code: "PLAN_MEMBER_LIMIT",
      message: `This circle has reached the ${plan.name} plan’s limit of ${plan.maxMembersPerCircle} members. The organizer can upgrade to add more.`,
    });
  }
  throw new ConflictException({ code: "GROUP_FULL", message: "This group has reached its member limit." });
}
