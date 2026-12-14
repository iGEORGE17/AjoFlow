import { ConflictException, ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { randomUUID } from "node:crypto";
import { Repository } from "typeorm";
import { BusinessesService } from "../businesses/businesses.service.js";
import { Business } from "../entities/business.entity.js";
import { Group } from "../entities/group.entity.js";
import { GroupMember } from "../entities/group-member.entity.js";
import { User } from "../entities/user.entity.js";
import { ContributionDue } from "../entities/contribution-due.entity.js";
import { ContributionRecord } from "../entities/contribution-record.entity.js";
import { PayoutSchedule } from "../entities/payout-schedule.entity.js";
import { AddGroupMemberDto } from "./dto/add-group-member.dto.js";
import { CreateGroupDto } from "./dto/create-group.dto.js";
import { UpdateGroupDto } from "./dto/update-group.dto.js";

@Injectable()
export class GroupsService {
  constructor(
    @InjectRepository(Group) private readonly groups: Repository<Group>,
    @InjectRepository(GroupMember) private readonly groupMembers: Repository<GroupMember>,
    @InjectRepository(Business) private readonly businesses: Repository<Business>,
    @InjectRepository(User) private readonly users: Repository<User>,
    @InjectRepository(ContributionDue) private readonly dues: Repository<ContributionDue>,
    @InjectRepository(ContributionRecord) private readonly contributionRecords: Repository<ContributionRecord>,
    @InjectRepository(PayoutSchedule) private readonly payoutSchedules: Repository<PayoutSchedule>,
    private readonly businessPolicy: BusinessesService,
  ) {}

  async create(userId: string, dto: CreateGroupDto) {
    await this.businessPolicy.requireRole(userId, dto.businessId, ["owner", "admin", "staff"]);
    const business = await this.businesses.findOneBy({ id: dto.businessId });
    const creator = await this.users.findOneBy({ id: userId });
    if (!business || !creator) throw new NotFoundException({ code: "NOT_FOUND", message: "Business or user not found." });
    return this.groups.save(
      this.groups.create({
        id: randomUUID(),
        business,
        name: dto.name.trim(),
        description: dto.description?.trim() ?? null,
        groupType: dto.groupType,
        currency: "NGN",
        status: dto.status ?? "draft",
        startDate: dto.startDate ?? null,
        endDate: dto.endDate ?? null,
        createdBy: creator,
      }),
    );
  }

  async list(userId: string, businessId?: string) {
    if (businessId) {
      await this.businessPolicy.requireMembership(userId, businessId);
      return this.groups.find({
        where: { business: { id: businessId } },
        relations: { business: true },
        order: { createdAt: "DESC" },
      });
    }

    const [businessMemberships, groupMemberships] = await Promise.all([
      this.businessPolicy.list(userId),
      this.groupMembers.find({
        where: { user: { id: userId }, status: "active" },
        relations: { group: true },
      }),
    ]);
    const businessIds = businessMemberships.map((membership) => membership.id);
    const groupIds = [...new Set(groupMemberships.map((membership) => membership.group.id))];
    if (businessIds.length === 0 && groupIds.length === 0) return [];

    const query = this.groups
      .createQueryBuilder("group")
      .leftJoinAndSelect("group.business", "business")
      .orderBy("group.createdAt", "DESC");
    if (businessIds.length > 0) {
      query.where("business.id IN (:...businessIds)", { businessIds });
    }
    if (groupIds.length > 0) {
      if (businessIds.length > 0) {
        query.orWhere("group.id IN (:...groupIds)", { groupIds });
      } else {
        query.where("group.id IN (:...groupIds)", { groupIds });
      }
    }
    return query.getMany();
  }

  async listMyMemberships(userId: string) {
    const memberships = await this.groupMembers.find({
      where: { user: { id: userId }, status: "active" },
      relations: { group: true },
      order: { joinedAt: "DESC" },
    });
    return memberships.map((membership) => ({
      groupId: membership.group.id,
      role: membership.role,
    }));
  }

  async get(userId: string, groupId: string) {
    const group = await this.groups.findOne({
      where: { id: groupId },
      relations: { business: true, createdBy: true },
    });
    if (!group) throw new NotFoundException({ code: "GROUP_NOT_FOUND", message: "Group not found." });
    const isBusinessMember = await this.businessPolicy.hasActiveMembership(
      userId,
      group.business.id,
    );
    if (!isBusinessMember) {
      const isGroupMember = await this.groupMembers.findOne({
        where: { group: { id: groupId }, user: { id: userId }, status: "active" },
        select: { id: true },
      });
      if (!isGroupMember) {
        throw new ForbiddenException({
          code: "GROUP_ACCESS_DENIED",
          message: "You do not have access to this group.",
        });
      }
    }
    return group;
  }

  async update(userId: string, groupId: string, dto: UpdateGroupDto) {
    const group = await this.get(userId, groupId);
    await this.businessPolicy.requireRole(userId, group.business.id, ["owner", "admin", "staff"]);
    if (dto.name !== undefined) group.name = dto.name.trim();
    if (dto.description !== undefined) group.description = dto.description;
    if (dto.status !== undefined) group.status = dto.status;
    if (dto.startDate !== undefined) group.startDate = dto.startDate;
    if (dto.endDate !== undefined) group.endDate = dto.endDate;
    return this.groups.save(group);
  }

  async archive(userId: string, groupId: string) {
    const group = await this.get(userId, groupId);
    await this.businessPolicy.requireRole(userId, group.business.id, ["owner", "admin"]);
    group.status = "archived";
    return this.groups.save(group);
  }

  async listMembers(userId: string, groupId: string) {
    await this.get(userId, groupId);
    const memberships = await this.groupMembers.find({
      where: { group: { id: groupId } },
      relations: { user: true },
      order: { joinedAt: "ASC" },
    });
    return memberships.map((membership) => ({
      id: membership.id,
      role: membership.role,
      status: membership.status,
      joinedAt: membership.joinedAt,
      user: {
        id: membership.user.id,
        fullName: membership.user.fullName,
        email: membership.user.email,
        phone: membership.user.phone,
      },
    }));
  }

  async addMember(userId: string, groupId: string, dto: AddGroupMemberDto) {
    const group = await this.get(userId, groupId);
    await this.businessPolicy.requireRole(userId, group.business.id, ["owner", "admin", "staff"]);
    const member = await this.users.findOneBy({ id: dto.userId });
    if (!member) throw new NotFoundException({ code: "MEMBER_NOT_FOUND", message: "User not found." });
    const existing = await this.groupMembers.findOne({
      where: { group: { id: groupId }, user: { id: dto.userId } },
    });
    if (existing) {
      if (existing.status === "active") throw new ConflictException({ code: "MEMBER_EXISTS", message: "User is already a member." });
      existing.status = "active";
      existing.role = dto.role ?? "member";
      return this.groupMembers.save(existing);
    }
    return this.groupMembers.save(
      this.groupMembers.create({
        id: randomUUID(),
        group,
        user: member,
        role: dto.role ?? "member",
        status: "active",
      }),
    );
  }

  async endMembership(userId: string, groupId: string, memberId: string) {
    const group = await this.get(userId, groupId);
    await this.businessPolicy.requireRole(userId, group.business.id, ["owner", "admin", "staff"]);
    const membership = await this.groupMembers.findOne({
      where: { id: memberId, group: { id: groupId } },
    });
    if (!membership) throw new NotFoundException({ code: "MEMBERSHIP_NOT_FOUND", message: "Group membership not found." });
    membership.status = "removed";
    return this.groupMembers.save(membership);
  }

  async summary(userId: string, groupId: string) {
    const group = await this.get(userId, groupId);
    const activeMembers = await this.groupMembers.count({
      where: { group: { id: groupId }, status: "active" },
    });
    const dueResult = await this.dues
      .createQueryBuilder("due")
      .select("COALESCE(SUM(due.expectedAmountKobo), 0)", "sum")
      .where("due.groupId = :groupId", { groupId })
      .getRawOne<{ sum: string }>();
    const recordResult = await this.contributionRecords
      .createQueryBuilder("record")
      .select("COALESCE(SUM(record.amountKobo), 0)", "sum")
      .where("record.groupId = :groupId", { groupId })
      .andWhere("record.status = :status", { status: "confirmed" })
      .getRawOne<{ sum: string }>();
    const expected = BigInt(dueResult?.sum ?? "0");
    const recorded = BigInt(recordResult?.sum ?? "0");
    const outstanding = expected > recorded ? expected - recorded : 0n;
    const upcomingPayouts = await this.payoutSchedules.count({
      where: [
        { group: { id: groupId }, status: "scheduled" },
        { group: { id: groupId }, status: "due" },
      ],
    });
    return {
      group,
      activeMembers,
      expectedContributionsKobo: expected.toString(),
      recordedContributionsKobo: recorded.toString(),
      outstandingKobo: outstanding.toString(),
      upcomingPayouts,
    };
  }
}
