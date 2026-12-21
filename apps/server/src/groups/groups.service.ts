import { ConflictException, ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import { and, asc, desc, eq, inArray, or, sql } from "drizzle-orm";
import { randomBytes, randomUUID } from "node:crypto";
import { BusinessesService } from "../businesses/businesses.service.js";
import { nextDueDate, todayInLagos } from "../contributions/next-due-date.js";
import {
  businessColumns,
  groupColumns,
  groupMemberColumns,
  omit,
  userColumns,
  userSummaryColumns,
} from "../database/columns.js";
import { type Database, InjectDb } from "../database/database.module.js";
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
      },
      where: eq(groups.inviteCode, normalizedCode),
      with: {
        business: { columns: { name: true } },
        createdBy: { columns: { fullName: true } },
      },
    });
    if (!group) throw new NotFoundException({ code: "INVITATION_NOT_FOUND", message: "We couldn’t find a group with that invitation code." });

    const [activeMemberCount, plan] = await Promise.all([
      this.db.$count(groupMembers, and(eq(groupMembers.groupId, group.id), eq(groupMembers.status, "active"))),
      this.db.query.contributionPlans.findFirst({
        columns: { amountKobo: true, frequency: true, startDate: true, dueDay: true, gracePeriodDays: true },
        where: and(eq(contributionPlans.groupId, group.id), eq(contributionPlans.status, "active")),
        orderBy: desc(contributionPlans.createdAt),
      }),
    ]);
    const { business, createdBy, status, ...groupDetails } = group;
    return {
      group: groupDetails,
      organizer: createdBy,
      business,
      activeMemberCount,
      spotsRemaining: Math.max(group.maxMembers - activeMemberCount, 0),
      contributionPlan: plan
        ? { amountKobo: plan.amountKobo, frequency: plan.frequency, startDate: plan.startDate, gracePeriodDays: plan.gracePeriodDays }
        : null,
      nextDueDate: plan ? nextDueDate(plan, todayInLagos()) : null,
      canJoin: status === "active" && activeMemberCount < group.maxMembers,
      joinBlockedReason: status !== "active"
        ? "The organizer hasn’t opened this group for members yet."
        : activeMemberCount >= group.maxMembers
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
      if (activeMemberCount >= group.maxMembers) {
        throw new ConflictException({ code: "GROUP_FULL", message: "This group has reached its member limit." });
      }

      const [membership] = existingMembership
        ? await tx.update(groupMembers)
          .set({ status: "active", role: "member", joinedAt: new Date() })
          .where(eq(groupMembers.id, existingMembership.id))
          .returning()
        : await tx.insert(groupMembers)
          .values({ id: randomUUID(), groupId: group.id, userId, role: "member", status: "active" })
          .returning();

      const plans = await tx.query.contributionPlans.findMany({
        where: and(eq(contributionPlans.groupId, group.id), eq(contributionPlans.status, "active")),
      });
      for (const plan of plans) {
        await tx.insert(contributionDues).values({
          id: randomUUID(),
          groupId: group.id,
          planId: plan.id,
          memberId: userId,
          periodStart: plan.startDate,
          dueDate: this.calculateDueDate(plan.startDate, plan.dueDay),
          expectedAmountKobo: plan.amountKobo,
          status: "pending",
        }).onConflictDoNothing();
      }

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
    return this.applyUpdate(group, {
      ...(dto.name !== undefined && { name: dto.name.trim() }),
      ...(dto.description !== undefined && { description: dto.description }),
      ...(dto.status !== undefined && { status: dto.status }),
      ...(dto.startDate !== undefined && { startDate: dto.startDate }),
      ...(dto.endDate !== undefined && { endDate: dto.endDate }),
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
    if (existing) {
      if (existing.status === "active") throw new ConflictException({ code: "MEMBER_EXISTS", message: "User is already a member." });
      const [reactivated] = await this.db
        .update(groupMembers)
        .set({ status: "active", role: dto.role ?? "member" })
        .where(eq(groupMembers.id, existing.id))
        .returning();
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
    return { ...omit(membership!, groupMemberColumns), group, user: member };
  }

  async endMembership(userId: string, groupId: string, memberId: string) {
    const group = await this.get(userId, groupId);
    await this.businessPolicy.requireRole(userId, group.business.id, ["owner", "admin", "staff"]);
    const [membership] = await this.db
      .update(groupMembers)
      .set({ status: "removed" })
      .where(and(eq(groupMembers.id, memberId), eq(groupMembers.groupId, groupId)))
      .returning();
    if (!membership) throw new NotFoundException({ code: "MEMBERSHIP_NOT_FOUND", message: "Group membership not found." });
    return omit(membership, groupMemberColumns);
  }

  async summary(userId: string, groupId: string) {
    const group = await this.get(userId, groupId);
    const [activeMembers, [dueResult], [recordResult], upcomingPayouts] = await Promise.all([
      this.db.$count(
        groupMembers,
        and(eq(groupMembers.groupId, groupId), eq(groupMembers.status, "active")),
      ),
      this.db
        .select({ sum: sql<string>`coalesce(sum(${contributionDues.expectedAmountKobo}), 0)` })
        .from(contributionDues)
        .where(eq(contributionDues.groupId, groupId)),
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

  private calculateDueDate(periodStart: string, dueDay: number): string {
    const date = new Date(`${periodStart}T00:00:00Z`);
    date.setUTCDate(Math.min(dueDay, 28));
    return date.toISOString().slice(0, 10);
  }

  /** Updates a group and returns it with the relations it was loaded with. */
  private async applyUpdate<G extends Awaited<ReturnType<GroupsService["get"]>>>(
    group: G,
    changes: Partial<typeof groups.$inferInsert>,
  ) {
    const [updated] = await this.db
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
