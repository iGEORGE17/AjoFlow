import { BadRequestException, ConflictException, Injectable, NotFoundException } from "@nestjs/common";
import { and, asc, desc, eq, inArray, notInArray, or } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { BusinessesService } from "../businesses/businesses.service.js";
import {
  businessColumns,
  groupColumns,
  omit,
  payoutRecordColumns,
  scheduleColumns,
  userColumns,
  userSummaryColumns,
} from "../database/columns.js";
import { type Database, InjectDb } from "../database/database.module.js";
import {
  groupMembers,
  idempotencyKeys,
  ledgerEntries,
  payoutRecords,
  payoutSchedules,
  users,
} from "../database/schema.js";
import { findAuthorizedGroup } from "../groups/authorized-group.js";
import { CreatePayoutScheduleDto } from "./dto/create-payout-schedule.dto.js";
import { RecordPayoutDto } from "./dto/record-payout.dto.js";
import { UpdatePayoutScheduleDto } from "./dto/update-payout-schedule.dto.js";

@Injectable()
export class PayoutsService {
  constructor(
    @InjectDb() private readonly db: Database,
    private readonly businessPolicy: BusinessesService,
  ) {}

  async createSchedule(userId: string, groupId: string, dto: CreatePayoutScheduleDto) {
    const group = await this.authorizedGroup(userId, groupId, ["owner", "admin", "staff"]);
    // memberId may be either the group membership id or the member's user id.
    const membership = await this.db.query.groupMembers.findFirst({
      columns: { id: true },
      where: and(
        or(eq(groupMembers.id, dto.memberId), eq(groupMembers.userId, dto.memberId)),
        eq(groupMembers.groupId, groupId),
        eq(groupMembers.status, "active"),
      ),
      with: { user: { columns: userColumns } },
    });
    if (!membership) throw new NotFoundException({ code: "MEMBER_NOT_FOUND", message: "Active group member not found." });
    const [schedule] = await this.db
      .insert(payoutSchedules)
      .values({
        id: randomUUID(),
        groupId: group.id,
        memberId: membership.user.id,
        payoutPosition: dto.payoutPosition,
        scheduledDate: dto.scheduledDate,
        expectedAmountKobo: dto.expectedAmountKobo.toString(),
        status: "scheduled",
      })
      .returning();
    return { ...omit(schedule!, scheduleColumns), group, member: membership.user };
  }

  async listSchedules(userId: string, groupId: string) {
    const group = await this.authorizedGroup(userId, groupId);
    const hasBusinessAccess = await this.businessPolicy.hasActiveMembership(userId, group.business.id);
    return this.db.query.payoutSchedules.findMany({
      columns: scheduleColumns,
      where: and(
        eq(payoutSchedules.groupId, groupId),
        hasBusinessAccess ? undefined : eq(payoutSchedules.memberId, userId),
      ),
      with: { member: { columns: userSummaryColumns }, group: { columns: { id: true, name: true } } },
      orderBy: [asc(payoutSchedules.payoutPosition), asc(payoutSchedules.scheduledDate)],
    });
  }

  async updateSchedule(userId: string, scheduleId: string, dto: UpdatePayoutScheduleDto) {
    const schedule = await this.findScheduleDetail(scheduleId);
    await this.businessPolicy.requireRole(userId, schedule.group.business.id, ["owner", "admin", "staff"]);
    const [updated] = await this.db
      .update(payoutSchedules)
      .set({
        ...(dto.payoutPosition !== undefined && { payoutPosition: dto.payoutPosition }),
        ...(dto.scheduledDate !== undefined && { scheduledDate: dto.scheduledDate }),
        ...(dto.expectedAmountKobo !== undefined && {
          expectedAmountKobo: dto.expectedAmountKobo.toString(),
        }),
        ...(dto.status !== undefined && { status: dto.status }),
      })
      .where(eq(payoutSchedules.id, scheduleId))
      .returning();
    return { ...omit(updated!, scheduleColumns), group: schedule.group, member: schedule.member };
  }

  async recordPayout(userId: string, scheduleId: string, dto: RecordPayoutDto, idempotencyKey: string) {
    const schedule = await this.findScheduleDetail(scheduleId);
    await this.businessPolicy.requireRole(userId, schedule.group.business.id, ["owner", "admin", "staff"]);

    if (!Number.isSafeInteger(dto.amountKobo) || dto.amountKobo <= 0) {
      throw new BadRequestException({ code: "INVALID_AMOUNT", message: "Amount must be a positive integer kobo value." });
    }
    const recorder = await this.db.query.users.findFirst({
      columns: userColumns,
      where: eq(users.id, userId),
    });
    if (!recorder) throw new NotFoundException({ code: "USER_NOT_FOUND", message: "User not found." });

    const scope = `payout:${scheduleId}`;
    const existing = await this.db.query.idempotencyKeys.findFirst({
      columns: { resourceId: true },
      where: and(eq(idempotencyKeys.scope, scope), eq(idempotencyKeys.key, idempotencyKey)),
    });
    if (existing) {
      const record = await this.db.query.payoutRecords.findFirst({
        columns: payoutRecordColumns,
        where: eq(payoutRecords.id, existing.resourceId),
      });
      if (record) return record;
    }

    return this.db.transaction(async (tx) => {
      // Claim the payout first: only one request can mark it paid, so it is
      // never paid twice, even when two people record it at once.
      const [claimed] = await tx
        .update(payoutSchedules)
        .set({ status: "paid" })
        .where(and(eq(payoutSchedules.id, schedule.id), notInArray(payoutSchedules.status, ["paid", "cancelled"])))
        .returning({ id: payoutSchedules.id });
      if (!claimed) {
        throw new ConflictException(
          schedule.status === "cancelled"
            ? { code: "PAYOUT_CANCELLED", message: "This payout was cancelled, so it can't be recorded." }
            : { code: "PAYOUT_ALREADY_RECORDED", message: "This payout has already been recorded." },
        );
      }
      const [record] = await tx
        .insert(payoutRecords)
        .values({
          id: randomUUID(),
          scheduleId: schedule.id,
          amountKobo: dto.amountKobo.toString(),
          paymentDate: dto.paymentDate,
          paymentMethod: dto.paymentMethod,
          reference: dto.reference?.trim() ?? null,
          notes: dto.notes?.trim() ?? null,
          recordedById: recorder.id,
          status: "recorded",
        })
        .returning();
      await tx.insert(ledgerEntries).values({
        id: randomUUID(),
        businessId: schedule.group.business.id,
        groupId: schedule.group.id,
        memberId: schedule.member.id,
        eventType: "payout",
        referenceType: "payout_record",
        referenceId: record!.id,
        amountKobo: record!.amountKobo,
        currency: "NGN",
        direction: "debit",
        reversalOfId: null,
        createdById: recorder.id,
      });
      await tx.insert(idempotencyKeys).values({
        id: randomUUID(),
        scope,
        key: idempotencyKey,
        resourceType: "payout_record",
        resourceId: record!.id,
        response: { id: record!.id },
      });
      // `schedule` is returned as loaded before this payout, as before the
      // Drizzle migration.
      return { ...omit(record!, payoutRecordColumns), schedule, recordedBy: recorder };
    });
  }

  async listRecords(userId: string, groupId?: string) {
    if (!groupId) return [];
    const group = await this.authorizedGroup(userId, groupId);
    const hasBusinessAccess = await this.businessPolicy.hasActiveMembership(userId, group.business.id);
    const visibleSchedules = this.db
      .select({ id: payoutSchedules.id })
      .from(payoutSchedules)
      .where(
        and(
          eq(payoutSchedules.groupId, groupId),
          hasBusinessAccess ? undefined : eq(payoutSchedules.memberId, userId),
        ),
      );
    return this.db.query.payoutRecords.findMany({
      columns: payoutRecordColumns,
      where: inArray(payoutRecords.scheduleId, visibleSchedules),
      with: {
        schedule: {
          columns: scheduleColumns,
          with: {
            group: { columns: groupColumns },
            member: { columns: userSummaryColumns },
          },
        },
        recordedBy: { columns: { id: true, fullName: true } },
      },
      orderBy: desc(payoutRecords.paymentDate),
    });
  }

  async summary(userId: string, groupId: string) {
    const group = await this.authorizedGroup(userId, groupId);
    const groupSchedules = this.db
      .select({ id: payoutSchedules.id })
      .from(payoutSchedules)
      .where(eq(payoutSchedules.groupId, groupId));
    const [scheduled, paid] = await Promise.all([
      this.db.$count(payoutSchedules, eq(payoutSchedules.groupId, groupId)),
      this.db.$count(payoutRecords, inArray(payoutRecords.scheduleId, groupSchedules)),
    ]);
    return { group, scheduledPayouts: scheduled, paidPayoutRecords: paid };
  }

  private authorizedGroup(userId: string, groupId: string, roles?: string[]) {
    return findAuthorizedGroup(this.db, this.businessPolicy, userId, groupId, roles);
  }

  private async findScheduleDetail(scheduleId: string) {
    const schedule = await this.db.query.payoutSchedules.findFirst({
      columns: scheduleColumns,
      where: eq(payoutSchedules.id, scheduleId),
      with: {
        group: { columns: groupColumns, with: { business: { columns: businessColumns } } },
        member: { columns: userColumns },
      },
    });
    if (!schedule) throw new NotFoundException({ code: "PAYOUT_SCHEDULE_NOT_FOUND", message: "Payout schedule not found." });
    return schedule;
  }
}
