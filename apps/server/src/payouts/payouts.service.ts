import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { randomUUID } from "node:crypto";
import { Repository } from "typeorm";
import { BusinessesService } from "../businesses/businesses.service.js";
import { Group } from "../entities/group.entity.js";
import { GroupMember } from "../entities/group-member.entity.js";
import { IdempotencyKey } from "../entities/idempotency-key.entity.js";
import { LedgerEntry } from "../entities/ledger-entry.entity.js";
import { PayoutRecord } from "../entities/payout-record.entity.js";
import { PayoutSchedule } from "../entities/payout-schedule.entity.js";
import { User } from "../entities/user.entity.js";
import { CreatePayoutScheduleDto } from "./dto/create-payout-schedule.dto.js";
import { RecordPayoutDto } from "./dto/record-payout.dto.js";
import { UpdatePayoutScheduleDto } from "./dto/update-payout-schedule.dto.js";

@Injectable()
export class PayoutsService {
  constructor(
    @InjectRepository(PayoutSchedule) private readonly schedules: Repository<PayoutSchedule>,
    @InjectRepository(PayoutRecord) private readonly records: Repository<PayoutRecord>,
    @InjectRepository(Group) private readonly groups: Repository<Group>,
    @InjectRepository(GroupMember) private readonly members: Repository<GroupMember>,
    @InjectRepository(User) private readonly users: Repository<User>,
    @InjectRepository(IdempotencyKey) private readonly idempotency: Repository<IdempotencyKey>,
    private readonly businessPolicy: BusinessesService,
  ) {}

  async createSchedule(userId: string, groupId: string, dto: CreatePayoutScheduleDto) {
    const group = await this.getAuthorizedGroup(userId, groupId, ["owner", "admin", "staff"]);
    const membership = await this.members.findOne({
      where: [
        { id: dto.memberId, group: { id: groupId }, status: "active" },
        { user: { id: dto.memberId }, group: { id: groupId }, status: "active" },
      ],
      relations: { user: true },
    });
    if (!membership) throw new NotFoundException({ code: "MEMBER_NOT_FOUND", message: "Active group member not found." });
    return this.schedules.save(
      this.schedules.create({
        id: randomUUID(),
        group,
        member: membership.user,
        payoutPosition: dto.payoutPosition,
        scheduledDate: dto.scheduledDate,
        expectedAmountKobo: dto.expectedAmountKobo.toString(),
        status: "scheduled",
      }),
    );
  }

  async listSchedules(userId: string, groupId: string) {
    const group = await this.getAuthorizedGroup(userId, groupId);
    const hasBusinessAccess = await this.businessPolicy.hasActiveMembership(
      userId,
      group.business.id,
    );
    const schedules = await this.schedules.find({
      where: hasBusinessAccess
        ? { group: { id: groupId } }
        : { group: { id: groupId }, member: { id: userId } },
      relations: { member: true },
      order: { payoutPosition: "ASC", scheduledDate: "ASC" },
    });
    return schedules.map((schedule) => ({
      ...schedule,
      member: {
        id: schedule.member.id,
        fullName: schedule.member.fullName,
        email: schedule.member.email,
        phone: schedule.member.phone,
      },
    }));
  }

  async updateSchedule(userId: string, scheduleId: string, dto: UpdatePayoutScheduleDto) {
    const schedule = await this.schedules.findOne({
      where: { id: scheduleId },
      relations: { group: { business: true }, member: true },
    });
    if (!schedule) throw new NotFoundException({ code: "PAYOUT_SCHEDULE_NOT_FOUND", message: "Payout schedule not found." });
    await this.businessPolicy.requireRole(userId, schedule.group.business.id, ["owner", "admin", "staff"]);
    if (dto.payoutPosition !== undefined) schedule.payoutPosition = dto.payoutPosition;
    if (dto.scheduledDate !== undefined) schedule.scheduledDate = dto.scheduledDate;
    if (dto.expectedAmountKobo !== undefined) schedule.expectedAmountKobo = dto.expectedAmountKobo.toString();
    if (dto.status !== undefined) schedule.status = dto.status;
    return this.schedules.save(schedule);
  }

  async recordPayout(userId: string, scheduleId: string, dto: RecordPayoutDto, idempotencyKey: string) {
    const schedule = await this.schedules.findOne({
      where: { id: scheduleId },
      relations: { group: { business: true }, member: true },
    });
    if (!schedule) throw new NotFoundException({ code: "PAYOUT_SCHEDULE_NOT_FOUND", message: "Payout schedule not found." });
    await this.businessPolicy.requireRole(userId, schedule.group.business.id, ["owner", "admin", "staff"]);

    if (!Number.isSafeInteger(dto.amountKobo) || dto.amountKobo <= 0) {
      throw new BadRequestException({ code: "INVALID_AMOUNT", message: "Amount must be a positive integer kobo value." });
    }
    const recorder = await this.users.findOneBy({ id: userId });
    if (!recorder) throw new NotFoundException({ code: "USER_NOT_FOUND", message: "User not found." });

    const scope = `payout:${scheduleId}`;
    const existing = await this.idempotency.findOne({ where: { scope, key: idempotencyKey } });
    if (existing) {
      const record = await this.records.findOneBy({ id: existing.resourceId });
      if (record) return record;
    }

    return this.records.manager.transaction(async (manager) => {
      const record = await manager.save(
        manager.create(PayoutRecord, {
          id: randomUUID(),
          schedule,
          amountKobo: dto.amountKobo.toString(),
          paymentDate: dto.paymentDate,
          paymentMethod: dto.paymentMethod,
          reference: dto.reference?.trim() ?? null,
          notes: dto.notes?.trim() ?? null,
          recordedBy: recorder,
          status: "recorded",
        }),
      );
      await manager.save(
        manager.create(LedgerEntry, {
          id: randomUUID(),
          business: schedule.group.business,
          group: schedule.group,
          member: schedule.member,
          eventType: "payout",
          referenceType: "payout_record",
          referenceId: record.id,
          amountKobo: record.amountKobo,
          currency: "NGN",
          direction: "debit",
          reversalOfId: null,
          createdBy: recorder,
        }),
      );
      schedule.status = "paid";
      await manager.save(schedule);
      await manager.save(
        manager.create(IdempotencyKey, {
          id: randomUUID(),
          scope,
          key: idempotencyKey,
          resourceType: "payout_record",
          resourceId: record.id,
          response: { id: record.id },
        }),
      );
      return record;
    });
  }

  async listRecords(userId: string, groupId?: string) {
    if (!groupId) return [];
    const group = await this.getAuthorizedGroup(userId, groupId);
    const hasBusinessAccess = await this.businessPolicy.hasActiveMembership(
      userId,
      group.business.id,
    );
    const records = await this.records.find({
      where: hasBusinessAccess
        ? { schedule: { group: { id: groupId } } }
        : { schedule: { group: { id: groupId }, member: { id: userId } } },
      relations: { schedule: { group: true, member: true }, recordedBy: true },
      order: { paymentDate: "DESC" },
    });
    return records.map((record) => ({
      ...record,
      schedule: {
        ...record.schedule,
        member: {
          id: record.schedule.member.id,
          fullName: record.schedule.member.fullName,
          email: record.schedule.member.email,
          phone: record.schedule.member.phone,
        },
      },
      recordedBy: {
        id: record.recordedBy.id,
        fullName: record.recordedBy.fullName,
      },
    }));
  }

  async summary(userId: string, groupId: string) {
    const group = await this.getAuthorizedGroup(userId, groupId);
    const scheduled = await this.schedules.count({ where: { group: { id: groupId } } });
    const paid = await this.records.count({ where: { schedule: { group: { id: groupId } } } });
    return { group, scheduledPayouts: scheduled, paidPayoutRecords: paid };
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
}
