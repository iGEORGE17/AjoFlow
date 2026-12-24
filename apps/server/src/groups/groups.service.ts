import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import { and, asc, desc, eq, gt, gte, inArray, lte, or, sql } from "drizzle-orm";
import { randomBytes, randomUUID } from "node:crypto";
import { BusinessesService } from "../businesses/businesses.service.js";
import { assertCanRunAnotherCircle, assertCircleHasRoom, memberCapacity, RUNNING_STATUSES } from "../billing/plans.js";
import { syncDues } from "../contributions/dues-sync.js";
import { nextDueDate, todayInLagos } from "../contributions/next-due-date.js";
import {
  businessColumns,
  groupColumns,
  groupMemberColumns,
  omit,
  userColumns,
  userSummaryColumns,
} from "../database/columns.js";
import { type Database, type DbExecutor, InjectDb } from "../database/database.module.js";
import {
  businesses,
  contributionDues,
  contributionPlans,
  contributionRecords,
  groupMembers,
  groups,
  payoutSchedules,
  users,
} from "../database/schema.js";
import { AddGroupMemberDto } from "./dto/add-group-member.dto.js";
import { CreateGroupDto } from "./dto/create-group.dto.js";
import { UpdateGroupDto } from "./dto/update-group.dto.js";

@Injectable()
export class GroupsService {
  constructor(
    @InjectDb() private readonly db: Database,
    private readonly businessPolicy: BusinessesService,
  ) {}

  async create(userId: string, dto: CreateGroupDto) {
    await this.businessPolicy.requireRole(userId, dto.businessId, ["owner", "admin", "staff"]);
    if ((RUNNING_STATUSES as readonly string[]).includes(dto.status ?? "draft")) {
      await assertCanRunAnotherCircle(this.db, dto.businessId);
    }
    const business = await this.db.query.businesses.findFirst({
      columns: businessColumns,
      where: eq(businesses.id, dto.businessId),
    });
    const creator = await this.db.query.users.findFirst({
      columns: userColumns,
      where: eq(users.id, userId),
    });
    if (!business || !creator) throw new NotFoundException({ code: "NOT_FOUND", message: "Business or user not found." });
    let group: typeof groups.$inferSelect | undefined;
    for (let attempt = 0; attempt < 5 && !group; attempt += 1) {
      const [created] = await this.db
        .insert(groups)
        .values({
          id: randomUUID(),
          inviteCode: `AJF-${randomBytes(4).toString("hex").toUpperCase()}`,
          businessId: business.id,
          name: dto.name.trim(),
          description: dto.description?.trim() ?? null,
          maxMembers: dto.maxMembers ?? 12,
          paymentMethod: dto.paymentMethod ?? "both",
          groupType: dto.groupType,
          currency: "NGN",
          status: dto.status ?? "draft",
          startDate: dto.startDate ?? null,
          endDate: dto.endDate ?? null,
          createdById: creator.id,
        })
        .onConflictDoNothing({ target: groups.inviteCode })
        .returning();
      group = created;
    }
    if (!group) throw new ConflictException({ code: "INVITE_CODE_UNAVAILABLE", message: "Unable to reserve an invitation code. Please try again." });
    return { ...omit(group, groupColumns), business, createdBy: creator };
  }

  async list(userId: string, businessId?: string) {
    if (businessId) {
      await this.businessPolicy.requireMembership(userId, businessId);
      const rows = await this.db.query.groups.findMany({
        columns: { businessId: false },
        where: eq(groups.businessId, businessId),
        with: { business: { columns: businessColumns }, createdBy: { columns: { fullName: true } } },
        orderBy: desc(groups.createdAt),
      });
      return rows.map((row) => withCreatorFlag(row, userId));
    }

    const [businessMemberships, groupMemberships] = await Promise.all([
      this.businessPolicy.list(userId),
      this.db.query.groupMembers.findMany({
        columns: { groupId: true },
        where: and(eq(groupMembers.userId, userId), eq(groupMembers.status, "active")),
      }),
    ]);
    const businessIds = businessMemberships.map((membership) => membership.id);
    const groupIds = [...new Set(groupMemberships.map((membership) => membership.groupId))];
    if (businessIds.length === 0 && groupIds.length === 0) return [];

    const rows = await this.db.query.groups.findMany({
      columns: { businessId: false },
      where: or(
        businessIds.length > 0 ? inArray(groups.businessId, businessIds) : undefined,
        groupIds.length > 0 ? inArray(groups.id, groupIds) : undefined,
      ),
      with: { business: { columns: businessColumns }, createdBy: { columns: { fullName: true } } },
      orderBy: desc(groups.createdAt),
    });
    return rows.map((row) => withCreatorFlag(row, userId));
  }

  async listMyMemberships(userId: string) {
    return this.db.query.groupMembers.findMany({
      columns: { groupId: true, role: true },
      where: and(eq(groupMembers.userId, userId), eq(groupMembers.status, "active")),
      orderBy: desc(groupMembers.joinedAt),
    });
  }

  /**
   * What anyone holding an invite code may see before joining. It returns only
   * what the join screens show: no contact details, ids other than the group's,
   * or business internals, since codes get passed around.
   */
  async previewInvitation(inviteCode: string) {
    const normalizedCode = inviteCode.trim().toUpperCase();
    const group = await this.db.query.groups.findFirst({
      columns: {
        id: true,
        name: true,
        description: true,
        groupType: true,
        status: true,
        inviteCode: true,
        startDate: true,
        maxMembers: true,
        paymentMethod: true,
        businessId: true,
      },
      where: eq(groups.inviteCode, normalizedCode),
      with: {
        business: { columns: { name: true } },
        createdBy: { columns: { fullName: true } },
      },
    });
    if (!group) throw new NotFoundException({ code: "INVITATION_NOT_FOUND", message: "We couldn’t find a group with that invitation code." });

    const [activeMemberCount, plan, { capacity }] = await Promise.all([
      this.db.$count(groupMembers, and(eq(groupMembers.groupId, group.id), eq(groupMembers.status, "active"))),
      this.db.query.contributionPlans.findFirst({
        columns: { amountKobo: true, frequency: true, startDate: true, dueDay: true, gracePeriodDays: true },
        where: and(eq(contributionPlans.groupId, group.id), eq(contributionPlans.status, "active")),
        orderBy: desc(contributionPlans.createdAt),
      }),
      // The circle's own limit, or its organizer's plan's if that's lower.
      memberCapacity(this.db, group),
    ]);
    const { business, createdBy, status, businessId: _businessId, ...groupDetails } = group;
    return {
      group: groupDetails,
      organizer: createdBy,
      business,
      activeMemberCount,
      spotsRemaining: Math.max(capacity - activeMemberCount, 0),
      contributionPlan: plan
        ? { amountKobo: plan.amountKobo, frequency: plan.frequency, startDate: plan.startDate, gracePeriodDays: plan.gracePeriodDays }
        : null,
      nextDueDate: plan ? nextDueDate(plan, todayInLagos()) : null,
      canJoin: status === "active" && activeMemberCount < capacity,
      joinBlockedReason: status !== "active"
        ? "The organizer hasn’t opened this group for members yet."
        : activeMemberCount >= capacity
          ? "This group has reached its member limit."
          : null,
    };
  }

  async acceptInvitation(userId: string, inviteCode: string) {
    const normalizedCode = inviteCode.trim().toUpperCase();
    return this.db.transaction(async (tx) => {
      const [lockedGroup] = await tx
        .select({ id: groups.id })
        .from(groups)
        .where(eq(groups.inviteCode, normalizedCode))
        .for("update");
      if (!lockedGroup) throw new NotFoundException({ code: "INVITATION_NOT_FOUND", message: "We couldn’t find a group with that invitation code." });

      const group = await tx.query.groups.findFirst({
        columns: groupColumns,
        where: eq(groups.id, lockedGroup.id),
      });
      if (!group) throw new NotFoundException({ code: "GROUP_NOT_FOUND", message: "The invited group is no longer available." });
      if (group.status !== "active") {
        throw new ConflictException({ code: "GROUP_NOT_OPEN", message: "The organizer hasn’t opened this group for members yet." });
      }

      const existingMembership = await tx.query.groupMembers.findFirst({
        where: and(eq(groupMembers.groupId, group.id), eq(groupMembers.userId, userId)),
      });
      if (existingMembership?.status === "active") {
        const activeMembers = await tx.query.groupMembers.findMany({
          columns: { id: true },
          where: and(eq(groupMembers.groupId, group.id), eq(groupMembers.status, "active")),
          orderBy: asc(groupMembers.joinedAt),
        });
        return { membershipId: existingMembership.id, memberNumber: activeMembers.findIndex((item) => item.id === existingMembership.id) + 1, alreadyMember: true, group: { id: group.id, name: group.name, inviteCode: group.inviteCode } };
      }

      const activeMemberCount = await tx.$count(groupMembers, and(eq(groupMembers.groupId, group.id), eq(groupMembers.status, "active")));
      const owner = await tx.query.groups.findFirst({ columns: { businessId: true }, where: eq(groups.id, group.id) });
      await assertCircleHasRoom(tx, { id: group.id, businessId: owner!.businessId, maxMembers: group.maxMembers });

      const [membership] = existingMembership
        ? await tx.update(groupMembers)
          .set({ status: "active", role: "member", joinedAt: new Date() })
          .where(eq(groupMembers.id, existingMembership.id))
          .returning()
        : await tx.insert(groupMembers)
          .values({ id: randomUUID(), groupId: group.id, userId, role: "member", status: "active" })
          .returning();

      // The new member owes from today: no dues from before they joined.
      await syncDues(tx, [group.id], { memberId: userId });

      return { membershipId: membership!.id, memberNumber: activeMemberCount + 1, alreadyMember: false, group: { id: group.id, name: group.name, inviteCode: group.inviteCode } };
    });
  }

  async get(userId: string, groupId: string) {
    const group = await this.db.query.groups.findFirst({
      columns: groupColumns,
      where: eq(groups.id, groupId),
      with: {
        business: { columns: businessColumns },
        createdBy: { columns: userColumns },
      },
    });
    if (!group) throw new NotFoundException({ code: "GROUP_NOT_FOUND", message: "Group not found." });
    const isBusinessMember = await this.businessPolicy.hasActiveMembership(userId, group.business.id);
    if (!isBusinessMember && !(await this.isActiveGroupMember(userId, groupId))) {
      throw new ForbiddenException({
        code: "GROUP_ACCESS_DENIED",
        message: "You do not have access to this group.",
      });
    }
    return group;
  }

  async update(userId: string, groupId: string, dto: UpdateGroupDto) {
    const group = await this.get(userId, groupId);
    await this.businessPolicy.requireRole(userId, group.business.id, ["owner", "admin", "staff"]);
    const status = dto.status ?? group.status;
    const running = (value: string) => (RUNNING_STATUSES as readonly string[]).includes(value);
    if (running(status) && !running(group.status)) {
      await assertCanRunAnotherCircle(this.db, group.business.id, group.id);
    }
    // Archiving, and bringing a circle back from the archive, is for owners
    // and admins, as with POST /groups/:id/archive.
    if (status !== group.status && (status === "archived" || group.status === "archived")) {
      await this.businessPolicy.requireRole(userId, group.business.id, ["owner", "admin"]);
    }
    if (dto.maxMembers !== undefined) {
      const activeMembers = await this.db.$count(
        groupMembers,
        and(eq(groupMembers.groupId, groupId), eq(groupMembers.status, "active")),
      );
      if (dto.maxMembers < activeMembers) {
        throw new BadRequestException({
          code: "MAX_MEMBERS_TOO_LOW",
          message: `This circle already has ${activeMembers} members. Remove members before lowering the limit.`,
        });
      }
    }
    const startDate = dto.startDate ?? group.startDate;
    const endDate = dto.endDate ?? group.endDate;
    if (startDate && endDate && endDate.slice(0, 10) < startDate.slice(0, 10)) {
      throw new BadRequestException({ code: "INVALID_DATES", message: "The end date can't be before the start date." });
    }

    const today = todayInLagos();
    return this.db.transaction(async (tx) => {
      if (group.status === "active" && status !== "active") {
        // Record what is owed up to now, then let go of dues not yet due:
        // members owe nothing for periods while the circle isn't running.
        await syncDues(tx, [group.id]);
        await tx
          .update(contributionDues)
          .set({ status: "waived" })
          .where(and(eq(contributionDues.groupId, group.id), eq(contributionDues.status, "pending"), gt(contributionDues.dueDate, today)));
      }
      const updated = await this.applyUpdate(group, {
        ...(dto.name !== undefined && { name: dto.name.trim() }),
        ...(dto.description !== undefined && { description: dto.description.trim() || null }),
        ...(dto.maxMembers !== undefined && { maxMembers: dto.maxMembers }),
        ...(dto.paymentMethod !== undefined && { paymentMethod: dto.paymentMethod }),
        ...(dto.status !== undefined && { status: dto.status }),
        ...(dto.startDate !== undefined && { startDate: dto.startDate }),
        ...(dto.endDate !== undefined && { endDate: dto.endDate }),
      }, tx);
      if (group.status !== "active" && group.status !== "draft" && status === "active") {
        // Reopening: the periods the circle was paused for are waived, and
        // dues start again from today. A draft opening for the first time
        // follows its plan's start date instead.
        // Dues let go when it paused that haven't fallen due yet are owed again.
        await tx
          .update(contributionDues)
          .set({ status: "pending" })
          .where(and(eq(contributionDues.groupId, group.id), eq(contributionDues.status, "waived"), gte(contributionDues.dueDate, today)));
        await syncDues(tx, [group.id], { waiveBefore: today });
      }
      return updated;
    });
  }

  async archive(userId: string, groupId: string) {
    const group = await this.get(userId, groupId);
    await this.businessPolicy.requireRole(userId, group.business.id, ["owner", "admin"]);
    return this.applyUpdate(group, { status: "archived" });
  }

  async listMembers(userId: string, groupId: string) {
    await this.get(userId, groupId);
    return this.db.query.groupMembers.findMany({
      columns: { id: true, role: true, status: true, joinedAt: true },
      where: eq(groupMembers.groupId, groupId),
      with: { user: { columns: userSummaryColumns } },
      orderBy: asc(groupMembers.joinedAt),
    });
  }

  async addMember(userId: string, groupId: string, dto: AddGroupMemberDto) {
    const group = await this.get(userId, groupId);
    await this.businessPolicy.requireRole(userId, group.business.id, ["owner", "admin", "staff"]);
    const member = await this.db.query.users.findFirst({
      columns: userColumns,
      where: eq(users.id, dto.userId),
    });
    if (!member) throw new NotFoundException({ code: "MEMBER_NOT_FOUND", message: "User not found." });
    const existing = await this.db.query.groupMembers.findFirst({
      where: and(eq(groupMembers.groupId, groupId), eq(groupMembers.userId, dto.userId)),
    });
    if (existing?.status === "active") throw new ConflictException({ code: "MEMBER_EXISTS", message: "User is already a member." });
    await assertCircleHasRoom(this.db, { id: group.id, businessId: group.business.id, maxMembers: group.maxMembers });
    if (existing) {
      const [reactivated] = await this.db
        .update(groupMembers)
        .set({ status: "active", role: dto.role ?? "member" })
        .where(eq(groupMembers.id, existing.id))
        .returning();
      await syncDues(this.db, [groupId], { memberId: dto.userId });
      return omit(reactivated!, groupMemberColumns);
    }
    const [membership] = await this.db
      .insert(groupMembers)
      .values({
        id: randomUUID(),
        groupId,
        userId: member.id,
        role: dto.role ?? "member",
        status: "active",
      })
      .returning();
    await syncDues(this.db, [groupId], { memberId: member.id });
    return { ...omit(membership!, groupMemberColumns), group, user: member };
  }

  async endMembership(userId: string, groupId: string, memberId: string) {
    const group = await this.get(userId, groupId);
    await this.businessPolicy.requireRole(userId, group.business.id, ["owner", "admin", "staff"]);
    const today = todayInLagos();
    return this.db.transaction(async (tx) => {
      const [membership] = await tx
        .update(groupMembers)
        .set({ status: "removed" })
        .where(and(eq(groupMembers.id, memberId), eq(groupMembers.groupId, groupId)))
        .returning();
      if (!membership) throw new NotFoundException({ code: "MEMBERSHIP_NOT_FOUND", message: "Group membership not found." });
      // What they already owe stays owed. Dues not yet due, and payouts they
      // haven't received, end with their membership.
      const cancelledDues = await tx
        .update(contributionDues)
        .set({ status: "cancelled" })
        .where(and(
          eq(contributionDues.groupId, groupId),
          eq(contributionDues.memberId, membership.userId),
          eq(contributionDues.status, "pending"),
          gt(contributionDues.dueDate, today),
        ))
        .returning({ id: contributionDues.id });
      const cancelledPayouts = await tx
        .update(payoutSchedules)
        .set({ status: "cancelled" })
        .where(and(
          eq(payoutSchedules.groupId, groupId),
          eq(payoutSchedules.memberId, membership.userId),
          inArray(payoutSchedules.status, ["scheduled", "due", "delayed"]),
        ))
        .returning({ id: payoutSchedules.id });
      return {
        ...omit(membership, groupMemberColumns),
        cancelledDues: cancelledDues.length,
        cancelledPayouts: cancelledPayouts.length,
      };
    });
  }

  async summary(userId: string, groupId: string) {
    const group = await this.get(userId, groupId);
    await syncDues(this.db, [groupId]);
    const [activeMembers, [dueResult], [recordResult], upcomingPayouts] = await Promise.all([
      this.db.$count(
        groupMembers,
        and(eq(groupMembers.groupId, groupId), eq(groupMembers.status, "active")),
      ),
      this.db
        .select({ sum: sql<string>`coalesce(sum(${contributionDues.expectedAmountKobo}), 0)` })
        .from(contributionDues)
        // Dues are created a few days ahead; only those already due count.
        .where(and(eq(contributionDues.groupId, groupId), lte(contributionDues.dueDate, todayInLagos()))),
      this.db
        .select({ sum: sql<string>`coalesce(sum(${contributionRecords.amountKobo}), 0)` })
        .from(contributionRecords)
        .where(
          and(
            eq(contributionRecords.groupId, groupId),
            eq(contributionRecords.status, "confirmed"),
          ),
        ),
      this.db.$count(
        payoutSchedules,
        and(
          eq(payoutSchedules.groupId, groupId),
          inArray(payoutSchedules.status, ["scheduled", "due"]),
        ),
      ),
    ]);
    const expected = BigInt(dueResult?.sum ?? "0");
    const recorded = BigInt(recordResult?.sum ?? "0");
    const outstanding = expected > recorded ? expected - recorded : 0n;
    return {
      group,
      activeMembers,
      expectedContributionsKobo: expected.toString(),
      recordedContributionsKobo: recorded.toString(),
      outstandingKobo: outstanding.toString(),
      upcomingPayouts,
    };
  }

  private async isActiveGroupMember(userId: string, groupId: string): Promise<boolean> {
    const membership = await this.db.query.groupMembers.findFirst({
      columns: { id: true },
      where: and(
        eq(groupMembers.groupId, groupId),
        eq(groupMembers.userId, userId),
        eq(groupMembers.status, "active"),
      ),
    });
    return membership !== undefined;
  }

  /** Updates a group and returns it with the relations it was loaded with. */
  private async applyUpdate<G extends Awaited<ReturnType<GroupsService["get"]>>>(
    group: G,
    changes: Partial<typeof groups.$inferInsert>,
    executor: DbExecutor = this.db,
  ) {
    const [updated] = await executor
      .update(groups)
      .set(changes)
      .where(eq(groups.id, group.id))
      .returning();
    return { ...omit(updated!, groupColumns), business: group.business, createdBy: group.createdBy };
  }
}

/** Replaces a group's creator ID with whether the given user created it. */
function withCreatorFlag<T extends { createdById: string }>(row: T, userId: string) {
  const { createdById, ...group } = row;
  return { ...group, createdByMe: createdById === userId };
}
