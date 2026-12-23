import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import { and, asc, desc, eq, gt, inArray, or, sql, type SQL } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { BusinessesService } from "../businesses/businesses.service.js";
import {
  businessColumns,
  contributionColumns,
  dueColumns,
  groupColumns,
  omit,
  planColumns,
  userColumns,
  userSummaryColumns,
} from "../database/columns.js";
import { type Database, type DbExecutor, InjectDb } from "../database/database.module.js";
import {
  contributionDues,
  contributionPlans,
  contributionRecords,
  groupMembers,
  idempotencyKeys,
  ledgerEntries,
  users,
} from "../database/schema.js";
import { findAuthorizedGroup } from "../groups/authorized-group.js";
import { syncDues } from "./dues-sync.js";
import { CreateContributionPlanDto } from "./dto/create-plan.dto.js";
import { UpdateContributionPlanDto } from "./dto/update-plan.dto.js";
import { todayInLagos } from "./next-due-date.js";
import { RecordContributionDto } from "./dto/record-contribution.dto.js";

/** Relations loaded for a single contribution record. */
const recordDetail = {
  business: { columns: businessColumns },
  group: { columns: groupColumns },
  member: { columns: userColumns },
  due: { columns: dueColumns },
  recordedBy: { columns: userColumns },
} as const;

@Injectable()
export class ContributionsService {
  constructor(
    @InjectDb() private readonly db: Database,
    private readonly businessPolicy: BusinessesService,
  ) {}

  async createPlan(userId: string, groupId: string, dto: CreateContributionPlanDto) {
    const group = await this.authorizedGroup(userId, groupId, ["owner", "admin", "staff"]);
    const plan = await this.db.transaction(async (tx) => {
      const [created] = await tx
        .insert(contributionPlans)
        .values({
          id: randomUUID(),
          groupId: group.id,
          amountKobo: dto.amountKobo.toString(),
          frequency: dto.frequency,
          startDate: dto.startDate,
          dueDay: dto.dueDay,
          gracePeriodDays: dto.gracePeriodDays ?? 0,
          status: "active",
        })
        .returning();
      // Everyone already in the circle owes from the plan's start.
      await syncDues(tx, [group.id]);
      return created!;
    });
    return { ...omit(plan, planColumns), group };
  }

  /**
   * Changes a plan's amount or grace period. A new amount applies to dues not
   * yet due (and unpaid); dues already due keep the amount members agreed to.
   */
  async updatePlan(userId: string, planId: string, dto: UpdateContributionPlanDto) {
    const plan = await this.db.query.contributionPlans.findFirst({ where: eq(contributionPlans.id, planId) });
    if (!plan) throw new NotFoundException({ code: "PLAN_NOT_FOUND", message: "Contribution plan not found." });
    const group = await this.authorizedGroup(userId, plan.groupId, ["owner", "admin", "staff"]);
    const updated = await this.db.transaction(async (tx) => {
      const [row] = await tx
        .update(contributionPlans)
        .set({
          ...(dto.amountKobo !== undefined && { amountKobo: dto.amountKobo.toString() }),
          ...(dto.gracePeriodDays !== undefined && { gracePeriodDays: dto.gracePeriodDays }),
        })
        .where(eq(contributionPlans.id, planId))
        .returning();
      if (dto.amountKobo !== undefined) {
        await tx
          .update(contributionDues)
          .set({ expectedAmountKobo: dto.amountKobo.toString() })
          .where(and(
            eq(contributionDues.planId, planId),
            eq(contributionDues.status, "pending"),
            gt(contributionDues.dueDate, todayInLagos()),
          ));
      }
      // Re-applies the grace period to unpaid dues.
      await syncDues(tx, [plan.groupId]);
      return row!;
    });
    return { ...omit(updated, planColumns), group };
  }

  async listPlans(userId: string, groupId: string) {
    await this.authorizedGroup(userId, groupId);
    return this.db.query.contributionPlans.findMany({
      columns: planColumns,
      where: eq(contributionPlans.groupId, groupId),
      orderBy: desc(contributionPlans.createdAt),
    });
  }

  async listDues(userId: string, groupId: string) {
    const group = await this.authorizedGroup(userId, groupId);
    await syncDues(this.db, [groupId]);
    const hasBusinessAccess = await this.businessPolicy.hasActiveMembership(userId, group.business.id);
    const dues = await this.db.query.contributionDues.findMany({
      where: and(
        eq(contributionDues.groupId, groupId),
        hasBusinessAccess ? undefined : eq(contributionDues.memberId, userId),
      ),
      with: {
        member: { columns: userSummaryColumns },
        plan: { columns: { id: true, amountKobo: true, frequency: true } },
      },
      // id breaks ties so rows with the same due date keep a stable order.
      orderBy: [asc(contributionDues.dueDate), asc(contributionDues.id)],
    });
    return dues.map((due) => ({
      id: due.id,
      group: { id: group.id, name: group.name },
      plan: due.plan,
      member: due.member,
      periodStart: due.periodStart,
      dueDate: due.dueDate,
      expectedAmountKobo: due.expectedAmountKobo,
      status: due.status,
    }));
  }

  async record(userId: string, dto: RecordContributionDto, idempotencyKey?: string) {
    const group = await this.authorizedGroup(userId, dto.groupId, ["owner", "admin", "staff"]);
    if (!Number.isSafeInteger(dto.amountKobo) || dto.amountKobo <= 0) {
      throw new BadRequestException({ code: "INVALID_AMOUNT", message: "Amount must be a positive integer kobo value." });
    }
    const member = await this.db.query.groupMembers.findFirst({
      columns: { id: true },
      where: and(
        eq(groupMembers.id, dto.memberId),
        eq(groupMembers.groupId, dto.groupId),
        eq(groupMembers.status, "active"),
      ),
      with: { user: { columns: userColumns } },
    });
    if (!member) throw new NotFoundException({ code: "MEMBER_NOT_FOUND", message: "Active group member not found." });
    const recorder = await this.db.query.users.findFirst({
      columns: userColumns,
      where: eq(users.id, userId),
    });
    if (!recorder) throw new NotFoundException({ code: "USER_NOT_FOUND", message: "Recording user not found." });

    const scope = `contribution:${dto.groupId}`;
    const key = idempotencyKey?.trim() || `${randomUUID()}`;
    const replayed = await this.findIdempotentResult(scope, key);
    if (replayed) return replayed;

    return this.db.transaction(async (tx) => {
      const due = dto.dueId
        ? await tx.query.contributionDues.findFirst({
            columns: dueColumns,
            where: and(
              eq(contributionDues.id, dto.dueId),
              eq(contributionDues.groupId, dto.groupId),
              eq(contributionDues.memberId, member.user.id),
            ),
          })
        : undefined;
      if (dto.dueId && !due) throw new NotFoundException({ code: "DUE_NOT_FOUND", message: "Contribution due not found." });

      if (due) {
        const paid = await this.confirmedTotal(tx, due.id);
        const outstanding = BigInt(due.expectedAmountKobo) - paid;
        if (BigInt(dto.amountKobo) > outstanding) {
          throw new BadRequestException({
            code: "CONTRIBUTION_OVERPAYMENT",
            message: "Payment exceeds the remaining outstanding amount. Flag or approve the excess separately.",
          });
        }
      }

      const [record] = await tx
        .insert(contributionRecords)
        .values({
          id: randomUUID(),
          businessId: group.business.id,
          groupId: group.id,
          memberId: member.user.id,
          dueId: due?.id ?? null,
          amountKobo: dto.amountKobo.toString(),
          paymentMethod: dto.paymentMethod,
          reference: dto.reference?.trim() ?? null,
          notes: dto.notes?.trim() ?? null,
          evidenceUrl: dto.evidenceUrl?.trim() ?? null,
          recordedById: recorder.id,
          recordedAt: dto.recordedAt ? new Date(dto.recordedAt) : new Date(),
          status: "confirmed",
        })
        .returning();

      await tx.insert(ledgerEntries).values({
        id: randomUUID(),
        businessId: group.business.id,
        groupId: group.id,
        memberId: member.user.id,
        eventType: "contribution",
        referenceType: "contribution_record",
        referenceId: record!.id,
        amountKobo: record!.amountKobo,
        currency: "NGN",
        direction: "credit",
        reversalOfId: null,
        createdById: recorder.id,
      });

      if (due) await this.refreshDueStatus(tx, due.id);

      await tx.insert(idempotencyKeys).values({
        id: randomUUID(),
        scope,
        key,
        resourceType: "contribution_record",
        resourceId: record!.id,
        response: { id: record!.id },
      });

      return {
        ...omit(record!, contributionColumns),
        business: group.business,
        group,
        member: member.user,
        due: due ?? null,
        recordedBy: recorder,
      };
    });
  }

  async reverse(userId: string, recordId: string, reason?: string) {
    const record = await this.db.query.contributionRecords.findFirst({
      columns: contributionColumns,
      where: eq(contributionRecords.id, recordId),
      with: recordDetail,
    });
    if (!record) throw new NotFoundException({ code: "CONTRIBUTION_NOT_FOUND", message: "Contribution not found." });
    await this.businessPolicy.requireRole(userId, record.business.id, ["owner", "admin"]);
    if (record.status === "reversed") return record;

    return this.db.transaction(async (tx) => {
      // Flip the status only if it is still confirmed, so concurrent requests
      // cannot write two reversal ledger entries.
      const [flipped] = await tx
        .update(contributionRecords)
        .set({ status: "reversed" })
        .where(and(eq(contributionRecords.id, record.id), eq(contributionRecords.status, "confirmed")))
        .returning({ id: contributionRecords.id });
      const reversed = { ...record, status: "reversed" as const };
      if (!flipped) return reversed;

      const recorder = await tx.query.users.findFirst({
        columns: { id: true },
        where: eq(users.id, userId),
      });
      if (!recorder) throw new NotFoundException({ code: "USER_NOT_FOUND", message: "User not found." });
      await tx.insert(ledgerEntries).values({
        id: randomUUID(),
        businessId: record.business.id,
        groupId: record.group.id,
        memberId: record.member.id,
        eventType: "reversal",
        referenceType: "contribution_record",
        referenceId: record.id,
        amountKobo: record.amountKobo,
        currency: "NGN",
        direction: "debit",
        reversalOfId: record.id,
        createdById: recorder.id,
      });
      if (record.due) await this.refreshDueStatus(tx, record.due.id);
      return { ...reversed, reversalReason: reason?.trim() || null };
    });
  }

  async list(userId: string, groupId?: string, memberId?: string) {
    let where: SQL | undefined;
    if (groupId) {
      const group = await this.authorizedGroup(userId, groupId);
      const hasBusinessAccess = await this.businessPolicy.hasActiveMembership(userId, group.business.id);
      if (!hasBusinessAccess && memberId && memberId !== userId) {
        throw new ForbiddenException({
          code: "CONTRIBUTION_ACCESS_DENIED",
          message: "Group members can only view their own contributions.",
        });
      }
      const visibleMember = memberId ?? (hasBusinessAccess ? undefined : userId);
      where = and(
        eq(contributionRecords.groupId, group.id),
        visibleMember ? eq(contributionRecords.memberId, visibleMember) : undefined,
      );
    } else if (memberId === userId) {
      where = eq(contributionRecords.memberId, userId);
    } else if (memberId) {
      // Another member's history: only records from businesses the requester
      // is an active member of. A member can belong to groups in several
      // businesses, and each business sees only its own records.
      const userBusinesses = await this.businessPolicy.list(userId);
      if (userBusinesses.length === 0) return [];
      where = and(
        eq(contributionRecords.memberId, memberId),
        inArray(
          contributionRecords.businessId,
          userBusinesses.map((business) => business.id),
        ),
      );
    } else {
      const [userBusinesses, memberships] = await Promise.all([
        this.businessPolicy.list(userId),
        this.db.query.groupMembers.findMany({
          columns: { groupId: true },
          where: and(eq(groupMembers.userId, userId), eq(groupMembers.status, "active")),
        }),
      ]);
      if (userBusinesses.length === 0 && memberships.length === 0) return [];
      where = or(
        ...userBusinesses.map((business) => eq(contributionRecords.businessId, business.id)),
        ...memberships.map((membership) =>
          and(
            eq(contributionRecords.groupId, membership.groupId),
            eq(contributionRecords.memberId, userId),
          ),
        ),
      );
    }

    return this.db.query.contributionRecords.findMany({
      columns: contributionColumns,
      where,
      with: {
        group: { columns: groupColumns },
        member: { columns: userSummaryColumns },
        due: { columns: dueColumns },
        recordedBy: { columns: { id: true, fullName: true } },
      },
      orderBy: desc(contributionRecords.recordedAt),
    });
  }

  async get(userId: string, recordId: string) {
    const record = await this.db.query.contributionRecords.findFirst({
      columns: contributionColumns,
      where: eq(contributionRecords.id, recordId),
      with: recordDetail,
    });
    if (!record) throw new NotFoundException({ code: "CONTRIBUTION_NOT_FOUND", message: "Contribution not found." });
    await this.businessPolicy.requireMembership(userId, record.business.id);
    return record;
  }

  private authorizedGroup(userId: string, groupId: string, roles?: string[]) {
    return findAuthorizedGroup(this.db, this.businessPolicy, userId, groupId, roles);
  }

  /** Returns the record an earlier request with the same idempotency key created. */
  private async findIdempotentResult(scope: string, key: string) {
    const existing = await this.db.query.idempotencyKeys.findFirst({
      columns: { resourceId: true },
      where: and(eq(idempotencyKeys.scope, scope), eq(idempotencyKeys.key, key)),
    });
    if (!existing) return undefined;
    return this.db.query.contributionRecords.findFirst({
      columns: contributionColumns,
      where: eq(contributionRecords.id, existing.resourceId),
    });
  }

  private async confirmedTotal(tx: DbExecutor, dueId: string): Promise<bigint> {
    const [result] = await tx
      .select({ sum: sql<string>`coalesce(sum(${contributionRecords.amountKobo}), 0)` })
      .from(contributionRecords)
      .where(and(eq(contributionRecords.dueId, dueId), eq(contributionRecords.status, "confirmed")));
    return BigInt(result?.sum ?? "0");
  }

  private async refreshDueStatus(tx: DbExecutor, dueId: string) {
    const due = await tx.query.contributionDues.findFirst({
      columns: { expectedAmountKobo: true },
      where: eq(contributionDues.id, dueId),
    });
    if (!due) return;
    const paid = await this.confirmedTotal(tx, dueId);
    const expected = BigInt(due.expectedAmountKobo);
    const status = paid >= expected ? "paid" : paid > 0n ? "partially_paid" : "pending";
    await tx.update(contributionDues).set({ status }).where(eq(contributionDues.id, dueId));
  }
}
