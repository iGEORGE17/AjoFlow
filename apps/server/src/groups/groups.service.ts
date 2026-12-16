import { ConflictException, ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import { and, asc, desc, eq, inArray, or, sql } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { BusinessesService } from "../businesses/businesses.service.js";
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
    const [group] = await this.db
      .insert(groups)
      .values({
        id: randomUUID(),
        businessId: business.id,
        name: dto.name.trim(),
        description: dto.description?.trim() ?? null,
        groupType: dto.groupType,
        currency: "NGN",
        status: dto.status ?? "draft",
        startDate: dto.startDate ?? null,
        endDate: dto.endDate ?? null,
        createdById: creator.id,
      })
      .returning();
    return { ...omit(group!, groupColumns), business, createdBy: creator };
  }

  async list(userId: string, businessId?: string) {
    if (businessId) {
      await this.businessPolicy.requireMembership(userId, businessId);
      return this.db.query.groups.findMany({
        columns: groupColumns,
        where: eq(groups.businessId, businessId),
        with: { business: { columns: businessColumns } },
        orderBy: desc(groups.createdAt),
      });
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

    return this.db.query.groups.findMany({
      columns: groupColumns,
      where: or(
        businessIds.length > 0 ? inArray(groups.businessId, businessIds) : undefined,
        groupIds.length > 0 ? inArray(groups.id, groupIds) : undefined,
      ),
      with: { business: { columns: businessColumns } },
      orderBy: desc(groups.createdAt),
    });
  }

  async listMyMemberships(userId: string) {
    return this.db.query.groupMembers.findMany({
      columns: { groupId: true, role: true },
      where: and(eq(groupMembers.userId, userId), eq(groupMembers.status, "active")),
      orderBy: desc(groupMembers.joinedAt),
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
