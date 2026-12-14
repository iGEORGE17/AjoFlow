import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { randomUUID } from "node:crypto";
import { Repository } from "typeorm";
import { BusinessesService } from "../businesses/businesses.service.js";
import { ContributionDue } from "../entities/contribution-due.entity.js";
import { ContributionPlan } from "../entities/contribution-plan.entity.js";
import { ContributionRecord } from "../entities/contribution-record.entity.js";
import { Group } from "../entities/group.entity.js";
import { GroupMember } from "../entities/group-member.entity.js";
import { IdempotencyKey } from "../entities/idempotency-key.entity.js";
import { LedgerEntry } from "../entities/ledger-entry.entity.js";
import { User } from "../entities/user.entity.js";
import { CreateContributionPlanDto } from "./dto/create-plan.dto.js";
import { RecordContributionDto } from "./dto/record-contribution.dto.js";

@Injectable()
export class ContributionsService {
  constructor(
    @InjectRepository(ContributionPlan) private readonly plans: Repository<ContributionPlan>,
    @InjectRepository(ContributionDue) private readonly dues: Repository<ContributionDue>,
    @InjectRepository(ContributionRecord) private readonly records: Repository<ContributionRecord>,
    @InjectRepository(Group) private readonly groups: Repository<Group>,
    @InjectRepository(GroupMember) private readonly members: Repository<GroupMember>,
    @InjectRepository(User) private readonly users: Repository<User>,
    @InjectRepository(IdempotencyKey) private readonly idempotency: Repository<IdempotencyKey>,
    private readonly businessPolicy: BusinessesService,
  ) {}

  async createPlan(userId: string, groupId: string, dto: CreateContributionPlanDto) {
    const group = await this.getAuthorizedGroup(userId, groupId, ["owner", "admin", "staff"]);
    const plan = await this.plans.save(
      this.plans.create({
        id: randomUUID(),
        group,
        amountKobo: dto.amountKobo.toString(),
        frequency: dto.frequency,
        startDate: dto.startDate,
        dueDay: dto.dueDay,
        gracePeriodDays: dto.gracePeriodDays ?? 0,
        status: "active",
      }),
    );
    await this.createInitialDues(plan);
    return plan;
  }

  async listPlans(userId: string, groupId: string) {
    await this.getAuthorizedGroup(userId, groupId);
    return this.plans.find({ where: { group: { id: groupId } }, order: { createdAt: "DESC" } });
  }

  async listDues(userId: string, groupId: string) {
    const group = await this.getAuthorizedGroup(userId, groupId);
    const hasBusinessAccess = await this.businessPolicy.hasActiveMembership(
      userId,
      group.business.id,
    );
    const dues = await this.dues.find({
      where: hasBusinessAccess
        ? { group: { id: groupId } }
        : { group: { id: groupId }, member: { id: userId } },
      relations: { member: true, plan: true },
      order: { dueDate: "ASC" },
    });
    return dues.map((due) => ({
      id: due.id,
      group: { id: group.id, name: group.name },
      plan: {
        id: due.plan.id,
        amountKobo: due.plan.amountKobo,
        frequency: due.plan.frequency,
      },
      member: {
        id: due.member.id,
        fullName: due.member.fullName,
        email: due.member.email,
        phone: due.member.phone,
      },
      periodStart: due.periodStart,
      dueDate: due.dueDate,
      expectedAmountKobo: due.expectedAmountKobo,
      status: due.status,
    }));
  }

  async record(userId: string, dto: RecordContributionDto, idempotencyKey?: string) {
    const group = await this.getAuthorizedGroup(userId, dto.groupId, ["owner", "admin", "staff"]);
    if (!Number.isSafeInteger(dto.amountKobo) || dto.amountKobo <= 0) {
      throw new BadRequestException({ code: "INVALID_AMOUNT", message: "Amount must be a positive integer kobo value." });
    }
    const member = await this.members.findOne({
      where: { id: dto.memberId, group: { id: dto.groupId }, status: "active" },
      relations: { user: true },
    });
    if (!member) throw new NotFoundException({ code: "MEMBER_NOT_FOUND", message: "Active group member not found." });
    const recorder = await this.users.findOneBy({ id: userId });
    if (!recorder) throw new NotFoundException({ code: "USER_NOT_FOUND", message: "Recording user not found." });

    const scope = `contribution:${dto.groupId}`;
    const key = idempotencyKey?.trim() || `${randomUUID()}`;
    const existing = await this.idempotency.findOne({ where: { scope, key } });
    if (existing) {
      const record = await this.records.findOneBy({ id: existing.resourceId });
      if (record) return record;
    }

    return this.records.manager.transaction(async (manager) => {
      const due = dto.dueId
        ? await manager.findOne(ContributionDue, {
            where: { id: dto.dueId, group: { id: dto.groupId }, member: { id: member.user.id } },
          })
        : null;
      if (dto.dueId && !due) throw new NotFoundException({ code: "DUE_NOT_FOUND", message: "Contribution due not found." });

      if (due) {
        const confirmed = await manager
          .createQueryBuilder(ContributionRecord, "record")
          .select("COALESCE(SUM(record.amountKobo), 0)", "sum")
          .where("record.dueId = :dueId", { dueId: due.id })
          .andWhere("record.status = :status", { status: "confirmed" })
          .getRawOne<{ sum: string }>();
        const paid = BigInt(confirmed?.sum ?? "0");
        const outstanding = BigInt(due.expectedAmountKobo) - paid;
        if (BigInt(dto.amountKobo) > outstanding) {
          throw new BadRequestException({
            code: "CONTRIBUTION_OVERPAYMENT",
            message: "Payment exceeds the remaining outstanding amount. Flag or approve the excess separately.",
          });
        }
      }

      const record = await manager.save(
        manager.create(ContributionRecord, {
          id: randomUUID(),
          business: group.business,
          group,
          member: member.user,
          due,
          amountKobo: dto.amountKobo.toString(),
          paymentMethod: dto.paymentMethod,
          reference: dto.reference?.trim() ?? null,
          notes: dto.notes?.trim() ?? null,
          evidenceUrl: dto.evidenceUrl?.trim() ?? null,
          recordedBy: recorder,
          recordedAt: dto.recordedAt ? new Date(dto.recordedAt) : new Date(),
          status: "confirmed",
        }),
      );

      await manager.save(
        manager.create(LedgerEntry, {
          id: randomUUID(),
          business: group.business,
          group,
          member: member.user,
          eventType: "contribution",
          referenceType: "contribution_record",
          referenceId: record.id,
          amountKobo: record.amountKobo,
          currency: "NGN",
          direction: "credit",
          reversalOfId: null,
          createdBy: recorder,
        }),
      );

      if (due) await this.refreshDueStatus(manager, due);

      await manager.save(
        manager.create(IdempotencyKey, {
          id: randomUUID(),
          scope,
          key,
          resourceType: "contribution_record",
          resourceId: record.id,
          response: { id: record.id },
        }),
      );
      return record;
    });
  }

  async reverse(userId: string, recordId: string, reason?: string) {
    const record = await this.records.findOne({
      where: { id: recordId },
      relations: { business: true, group: true, member: true, due: true, recordedBy: true },
    });
    if (!record) throw new NotFoundException({ code: "CONTRIBUTION_NOT_FOUND", message: "Contribution not found." });
    await this.businessPolicy.requireRole(userId, record.business.id, ["owner", "admin"]);
    if (record.status === "reversed") return record;

    return this.records.manager.transaction(async (manager) => {
      record.status = "reversed";
      await manager.save(record);
      const recorder = await manager.findOneBy(User, { id: userId });
      if (!recorder) throw new NotFoundException({ code: "USER_NOT_FOUND", message: "User not found." });
      await manager.save(
        manager.create(LedgerEntry, {
          id: randomUUID(),
          business: record.business,
          group: record.group,
          member: record.member,
          eventType: "reversal",
          referenceType: "contribution_record",
          referenceId: record.id,
          amountKobo: record.amountKobo,
          currency: "NGN",
          direction: "debit",
          reversalOfId: record.id,
          createdBy: recorder,
        }),
      );
      if (record.due) await this.refreshDueStatus(manager, record.due);
      return { ...record, reversalReason: reason?.trim() || null };
    });
  }

  async list(userId: string, groupId?: string, memberId?: string) {
    let where: Record<string, unknown>[] = [];
    if (groupId) {
      const group = await this.getAuthorizedGroup(userId, groupId);
      const hasBusinessAccess = await this.businessPolicy.hasActiveMembership(
        userId,
        group.business.id,
      );
      if (!hasBusinessAccess && memberId && memberId !== userId) {
        throw new ForbiddenException({
          code: "CONTRIBUTION_ACCESS_DENIED",
          message: "Group members can only view their own contributions.",
        });
      }
      where = [
        {
          group: { id: group.id },
          ...(!hasBusinessAccess ? { member: { id: userId } } : {}),
          ...(memberId ? { member: { id: memberId } } : {}),
        },
      ];
    }
    if (!groupId && memberId === userId) {
      where = [{ member: { id: userId } }];
    } else if (!groupId && memberId) {
      const memberRecords = await this.records.find({
        where: { member: { id: memberId } },
        relations: { business: true },
        take: 1,
      });
      if (userId !== memberId) {
        if (memberRecords.length === 0) return [];
        await this.businessPolicy.requireMembership(userId, memberRecords[0]!.business.id);
      }
      where = [{ member: { id: memberId } }];
    }
    if (!groupId && !memberId) {
      const [businesses, memberships] = await Promise.all([
        this.businessPolicy.list(userId),
        this.members.find({
          where: { user: { id: userId }, status: "active" },
          relations: { group: true },
        }),
      ]);
      where = [
        ...businesses.map((business) => ({ business: { id: business.id } })),
        ...memberships.map((membership) => ({
          group: { id: membership.group.id },
          member: { id: userId },
        })),
      ];
      if (where.length === 0) return [];
    }
    const records = await this.records.find({
      where,
      relations: { group: true, member: true, due: true, recordedBy: true },
      order: { recordedAt: "DESC" },
    });
    return records.map((record) => ({
      ...record,
      member: {
        id: record.member.id,
        fullName: record.member.fullName,
        email: record.member.email,
        phone: record.member.phone,
      },
      recordedBy: {
        id: record.recordedBy.id,
        fullName: record.recordedBy.fullName,
      },
    }));
  }

  async get(userId: string, recordId: string) {
    const record = await this.records.findOne({
      where: { id: recordId },
      relations: { business: true, group: true, member: true, due: true, recordedBy: true },
    });
    if (!record) throw new NotFoundException({ code: "CONTRIBUTION_NOT_FOUND", message: "Contribution not found." });
    await this.businessPolicy.requireMembership(userId, record.business.id);
    return record;
  }

  private async getAuthorizedGroup(userId: string, groupId: string, roles?: string[]) {
    const group = await this.groups.findOne({
      where: { id: groupId },
      relations: { business: true },
    });
    if (!group) throw new NotFoundException({ code: "GROUP_NOT_FOUND", message: "Group not found." });
    if (roles) {
      await this.businessPolicy.requireRole(userId, group.business.id, roles);
    } else {
      const hasBusinessAccess = await this.businessPolicy.hasActiveMembership(
        userId,
        group.business.id,
      );
      if (!hasBusinessAccess) {
        const hasGroupMembership = await this.members.findOne({
          where: { group: { id: groupId }, user: { id: userId }, status: "active" },
          select: { id: true },
        });
        if (!hasGroupMembership) {
          throw new ForbiddenException({
            code: "GROUP_ACCESS_DENIED",
            message: "You do not have access to this group.",
          });
        }
      }
    }
    return group;
  }

  private async createInitialDues(plan: ContributionPlan) {
    const activeMembers = await this.members.find({
      where: { group: { id: plan.group.id }, status: "active" },
      relations: { user: true },
    });
    for (const membership of activeMembers) {
      const periodStart = plan.startDate;
      const dueDate = this.calculateDueDate(periodStart, plan.dueDay);
      await this.dues.save(
        this.dues.create({
          id: randomUUID(),
          group: plan.group,
          plan,
          member: membership.user,
          periodStart,
          dueDate,
          expectedAmountKobo: plan.amountKobo,
          status: "pending",
        }),
      );
    }
  }

  private calculateDueDate(periodStart: string, dueDay: number): string {
    const date = new Date(`${periodStart}T00:00:00Z`);
    date.setUTCDate(Math.min(dueDay, 28));
    return date.toISOString().slice(0, 10);
  }

  private async refreshDueStatus(manager: import("typeorm").EntityManager, due: ContributionDue) {
    const dueRow = await manager.findOne(ContributionDue, { where: { id: due.id } });
    if (!dueRow) return;
    const confirmed = await manager
      .createQueryBuilder(ContributionRecord, "record")
      .select("COALESCE(SUM(record.amountKobo), 0)", "sum")
      .where("record.dueId = :dueId", { dueId: due.id })
      .andWhere("record.status = :status", { status: "confirmed" })
      .getRawOne<{ sum: string }>();
    const paid = BigInt(confirmed?.sum ?? "0");
    const expected = BigInt(dueRow.expectedAmountKobo);
    dueRow.status =
      paid >= expected ? "paid" : paid > 0n ? "partially_paid" : "pending";
    await manager.save(dueRow);
  }
}
