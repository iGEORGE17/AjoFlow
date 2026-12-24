import { Injectable } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { and, desc, eq, gte, inArray, lte, ne, or, type SQL } from "drizzle-orm";
import { alias, type PgColumn } from "drizzle-orm/pg-core";
import { syncDues } from "../contributions/dues-sync.js";
import { todayInLagos } from "../contributions/next-due-date.js";
import { supportAdminEmails } from "../support/support.service.js";
import { type Database, InjectDb } from "../database/database.module.js";
import {
  businessMemberships,
  contributionDues,
  contributionPlans,
  contributionRecords,
  groupMembers,
  groups,
  ledgerEntries,
  notificationCursors,
  notificationPreferences,
  notificationReads,
  payoutRecords,
  supportMessages,
  supportTickets,
  payoutSchedules,
  users,
} from "../database/schema.js";

// Notifications are worked out from what has happened in the user's circles:
//
// - Organizers (active members of the circle's business) hear about payments
//   recorded or reversed, members joining, members overdue, and payouts sent,
//   coming up or late.
// - Members hear only about themselves: their payments, their dues coming up
//   or overdue, and their payouts.
//
// Only read state is stored. Things the user did themselves (a payment they
// recorded, a payout they sent) are left out: organizers record every payment,
// and listing their own work would bury the alerts that need them.

export type NotificationCategory = "Contributions" | "Payouts" | "Members" | "Support";

export interface NotificationItem {
  /** Stable id: the kind of event and the record it is about. */
  key: string;
  category: NotificationCategory;
  title: string;
  message: string;
  occurredAt: string;
  unread: boolean;
  /** Where to see the details in the web app. */
  href: string | null;
}

interface Draft {
  key: string;
  category: NotificationCategory;
  title: string;
  message: string;
  occurredAt: Date;
  href: string | null;
}

const WINDOW_DAYS = 60;
const LIMIT = 100;
/** How long before a due date members are reminded. */
const DUE_SOON_DAYS = 3;
/** How long before a payout date organizers and the receiving member hear about it. */
const PAYOUT_SOON_DAYS = 3;
const UNPAID = ["pending", "partially_paid", "overdue"] as const;
const UNPAID_PAYOUT = ["scheduled", "due", "delayed"] as const;

/** Categories a user can turn off, and the kinds of notification in each. */
export const NOTIFICATION_TOPICS = {
  payments: ["payment", "reversal"],
  dues: ["overdue", "overdue-circle", "due-soon"],
  payouts: ["payout", "payout-soon", "payout-late"],
  members: ["joined"],
} as const;
export type NotificationTopic = keyof typeof NOTIFICATION_TOPICS;
const topicOfKind = new Map<string, NotificationTopic>(
  Object.entries(NOTIFICATION_TOPICS).flatMap(([topic, kinds]) => kinds.map((kind) => [kind, topic as NotificationTopic])),
);

/** Keys are the event kind and record ids or dates, e.g. `payment:<uuid>`. */
export const NOTIFICATION_KEY_PATTERN = /^[a-z-]{3,24}(:[0-9A-Za-z-]{1,40}){1,2}$/;

const DAY_MS = 24 * 60 * 60 * 1000;
const addDays = (date: string, days: number) =>
  new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);
/**
 * When a date-based alert appears: 08:00 in Lagos on the given date, or when
 * its record was created if that is later (a plan started in the past
 * shouldn't produce alerts that are already old, and so already read).
 */
const morningOf = (date: string, createdAt: Date) =>
  new Date(Math.max(Date.parse(`${date}T08:00:00+01:00`), createdAt.getTime()));
const shortDate = (date: string) =>
  new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" }).format(
    new Date(`${date}T00:00:00Z`),
  );
const naira = (kobo: string | number) =>
  `₦${(Number(kobo) / 100).toLocaleString("en-NG", { maximumFractionDigits: 2 })}`;
const paymentMethods: Record<string, string> = { cash: "Cash", bank_transfer: "Bank transfer", other: "Other" };
const people = (names: string[]) =>
  names.length <= 2
    ? names.join(" and ")
    : `${names.slice(0, 2).join(", ")} and ${names.length - 2} other${names.length === 3 ? "" : "s"}`;

@Injectable()
export class NotificationsService {
  constructor(
    @InjectDb() private readonly db: Database,
    private readonly config: ConfigService,
  ) {}

  async list(userId: string): Promise<{ items: NotificationItem[]; unreadCount: number }> {
    const now = new Date();
    const [drafts, readState, { muted }] = await Promise.all([
      this.drafts(userId, now),
      this.readState(userId),
      this.preferences(userId),
    ]);
    const mutedTopics = new Set<string>(muted);
    const items = drafts
      .filter((draft) => draft.occurredAt <= now)
      .filter((draft) => !mutedTopics.has(topicOfKind.get(draft.key.split(":")[0]!) ?? ""))
      .sort((a, b) => b.occurredAt.getTime() - a.occurredAt.getTime())
      .slice(0, LIMIT)
      .map(({ occurredAt, ...draft }) => ({
        ...draft,
        occurredAt: occurredAt.toISOString(),
        unread: occurredAt > readState.readBefore && !readState.readKeys.has(draft.key),
      }));
    return { items, unreadCount: items.filter((item) => item.unread).length };
  }

  async unreadCount(userId: string): Promise<{ unreadCount: number }> {
    const { unreadCount } = await this.list(userId);
    return { unreadCount };
  }

  async preferences(userId: string): Promise<{ muted: NotificationTopic[] }> {
    const row = await this.db.query.notificationPreferences.findFirst({
      where: eq(notificationPreferences.userId, userId),
    });
    return { muted: (row?.muted ?? []).filter((topic): topic is NotificationTopic => topic in NOTIFICATION_TOPICS) };
  }

  async setPreferences(userId: string, muted: NotificationTopic[]): Promise<{ muted: NotificationTopic[] }> {
    const unique = [...new Set(muted)];
    await this.db
      .insert(notificationPreferences)
      .values({ userId, muted: unique })
      .onConflictDoUpdate({ target: notificationPreferences.userId, set: { muted: unique, updatedAt: new Date() } });
    return { muted: unique };
  }

  async markRead(userId: string, keys: string[]): Promise<{ unreadCount: number }> {
    const unique = [...new Set(keys)];
    if (unique.length > 0) {
      await this.db
        .insert(notificationReads)
        .values(unique.map((notificationKey) => ({ userId, notificationKey })))
        .onConflictDoNothing();
    }
    return this.unreadCount(userId);
  }

  async markAllRead(userId: string): Promise<{ unreadCount: number }> {
    const readAllAt = new Date();
    await this.db.transaction(async (tx) => {
      await tx
        .insert(notificationCursors)
        .values({ userId, readAllAt })
        .onConflictDoUpdate({ target: notificationCursors.userId, set: { readAllAt } });
      // Everything up to now is covered by the cursor.
      await tx.delete(notificationReads).where(eq(notificationReads.userId, userId));
    });
    return this.unreadCount(userId);
  }

  /** Notifications from before this time are read, as are the listed keys. */
  private async readState(userId: string) {
    const [user, cursor, reads] = await Promise.all([
      this.db.query.users.findFirst({ columns: { createdAt: true }, where: eq(users.id, userId) }),
      this.db.query.notificationCursors.findFirst({ where: eq(notificationCursors.userId, userId) }),
      this.db
        .select({ key: notificationReads.notificationKey })
        .from(notificationReads)
        .where(eq(notificationReads.userId, userId)),
    ]);
    // A new account starts with nothing unread from before it existed.
    const times = [user?.createdAt, cursor?.readAllAt].filter((time): time is Date => Boolean(time));
    return {
      readBefore: new Date(Math.max(0, ...times.map((time) => time.getTime()))),
      readKeys: new Set(reads.map((read) => read.key)),
    };
  }

  private async drafts(userId: string, now: Date): Promise<Draft[]> {
    const today = todayInLagos(now);
    const since = new Date(now.getTime() - WINDOW_DAYS * DAY_MS);
    const sinceDate = todayInLagos(since);

    // Circles the user manages: every circle of a business they belong to.
    const businessRows = await this.db
      .select({ businessId: businessMemberships.businessId })
      .from(businessMemberships)
      .where(and(eq(businessMemberships.userId, userId), eq(businessMemberships.status, "active")));
    const managedRows = businessRows.length
      ? await this.db
          .select({ id: groups.id })
          .from(groups)
          .where(inArray(groups.businessId, businessRows.map((row) => row.businessId)))
      : [];
    const managedIds = managedRows.map((row) => row.id);
    const managed = new Set(managedIds);

    // Bring dues up to date first, so reminders and overdue alerts include
    // periods that have just come round.
    const memberRows = await this.db
      .select({ groupId: groupMembers.groupId })
      .from(groupMembers)
      .where(and(eq(groupMembers.userId, userId), eq(groupMembers.status, "active")));
    await syncDues(this.db, [...managedIds, ...memberRows.map((row) => row.groupId)]);

    /** Rows in a managed circle, or about the user in any circle. */
    const visible = (groupColumn: PgColumn, memberColumn: PgColumn): SQL =>
      managedIds.length
        ? or(inArray(groupColumn, managedIds), eq(memberColumn, userId))!
        : eq(memberColumn, userId);

    const member = alias(users, "member");
    const actor = alias(users, "actor");

    const [payments, reversals, joins, dues, payouts, upcomingPayouts] = await Promise.all([
      this.db
        .select({
          id: contributionRecords.id,
          groupId: contributionRecords.groupId,
          memberId: contributionRecords.memberId,
          memberName: member.fullName,
          amountKobo: contributionRecords.amountKobo,
          paymentMethod: contributionRecords.paymentMethod,
          createdAt: contributionRecords.createdAt,
          recordedById: contributionRecords.recordedById,
          recordedByName: actor.fullName,
        })
        .from(contributionRecords)
        .innerJoin(member, eq(member.id, contributionRecords.memberId))
        .innerJoin(actor, eq(actor.id, contributionRecords.recordedById))
        .where(
          and(
            visible(contributionRecords.groupId, contributionRecords.memberId),
            ne(contributionRecords.recordedById, userId),
            gte(contributionRecords.createdAt, since),
          ),
        )
        .orderBy(desc(contributionRecords.createdAt))
        .limit(LIMIT),
      this.db
        .select({
          id: ledgerEntries.id,
          groupId: ledgerEntries.groupId,
          memberId: ledgerEntries.memberId,
          memberName: member.fullName,
          amountKobo: ledgerEntries.amountKobo,
          createdAt: ledgerEntries.createdAt,
          createdById: ledgerEntries.createdById,
        })
        .from(ledgerEntries)
        .leftJoin(member, eq(member.id, ledgerEntries.memberId))
        .where(
          and(
            eq(ledgerEntries.eventType, "reversal"),
            visible(ledgerEntries.groupId, ledgerEntries.memberId),
            ne(ledgerEntries.createdById, userId),
            gte(ledgerEntries.createdAt, since),
          ),
        )
        .orderBy(desc(ledgerEntries.createdAt))
        .limit(LIMIT),
      managedIds.length
        ? this.db
            .select({
              id: groupMembers.id,
              groupId: groupMembers.groupId,
              memberName: member.fullName,
              joinedAt: groupMembers.joinedAt,
            })
            .from(groupMembers)
            .innerJoin(member, eq(member.id, groupMembers.userId))
            .where(
              and(
                inArray(groupMembers.groupId, managedIds),
                eq(groupMembers.status, "active"),
                ne(groupMembers.userId, userId),
                gte(groupMembers.joinedAt, since),
              ),
            )
            .orderBy(desc(groupMembers.joinedAt))
            .limit(LIMIT)
        : Promise.resolve([]),
      this.db
        .select({
          id: contributionDues.id,
          groupId: contributionDues.groupId,
          memberId: contributionDues.memberId,
          memberName: member.fullName,
          dueDate: contributionDues.dueDate,
          expectedAmountKobo: contributionDues.expectedAmountKobo,
          status: contributionDues.status,
          createdAt: contributionDues.createdAt,
          gracePeriodDays: contributionPlans.gracePeriodDays,
        })
        .from(contributionDues)
        .innerJoin(contributionPlans, eq(contributionPlans.id, contributionDues.planId))
        .innerJoin(member, eq(member.id, contributionDues.memberId))
        .innerJoin(groups, eq(groups.id, contributionDues.groupId))
        .where(
          and(
            visible(contributionDues.groupId, contributionDues.memberId),
            inArray(contributionDues.status, [...UNPAID]),
            inArray(groups.status, ["active", "paused"]),
            // Grace periods are short; 31 days before the window is plenty.
            gte(contributionDues.dueDate, addDays(sinceDate, -31)),
            lte(contributionDues.dueDate, addDays(today, DUE_SOON_DAYS)),
          ),
        ),
      this.db
        .select({
          id: payoutRecords.id,
          groupId: payoutSchedules.groupId,
          memberId: payoutSchedules.memberId,
          memberName: member.fullName,
          amountKobo: payoutRecords.amountKobo,
          paymentMethod: payoutRecords.paymentMethod,
          createdAt: payoutRecords.createdAt,
          recordedById: payoutRecords.recordedById,
        })
        .from(payoutRecords)
        .innerJoin(payoutSchedules, eq(payoutSchedules.id, payoutRecords.scheduleId))
        .innerJoin(member, eq(member.id, payoutSchedules.memberId))
        .where(
          and(
            visible(payoutSchedules.groupId, payoutSchedules.memberId),
            ne(payoutRecords.recordedById, userId),
            gte(payoutRecords.createdAt, since),
          ),
        )
        .orderBy(desc(payoutRecords.createdAt))
        .limit(LIMIT),
      this.db
        .select({
          id: payoutSchedules.id,
          groupId: payoutSchedules.groupId,
          memberId: payoutSchedules.memberId,
          memberName: member.fullName,
          payoutPosition: payoutSchedules.payoutPosition,
          scheduledDate: payoutSchedules.scheduledDate,
          expectedAmountKobo: payoutSchedules.expectedAmountKobo,
          createdAt: payoutSchedules.createdAt,
        })
        .from(payoutSchedules)
        .innerJoin(member, eq(member.id, payoutSchedules.memberId))
        .innerJoin(groups, eq(groups.id, payoutSchedules.groupId))
        .where(
          and(
            visible(payoutSchedules.groupId, payoutSchedules.memberId),
            inArray(payoutSchedules.status, [...UNPAID_PAYOUT]),
            inArray(groups.status, ["active", "paused"]),
            gte(payoutSchedules.scheduledDate, addDays(sinceDate, -1)),
            lte(payoutSchedules.scheduledDate, addDays(today, PAYOUT_SOON_DAYS)),
          ),
        ),
    ]);

    const groupIds = new Set<string>([
      ...payments.map((row) => row.groupId),
      ...reversals.map((row) => row.groupId),
      ...joins.map((row) => row.groupId),
      ...dues.map((row) => row.groupId),
      ...payouts.map((row) => row.groupId),
      ...upcomingPayouts.map((row) => row.groupId),
    ]);
    const groupNames = new Map(
      groupIds.size
        ? (
            await this.db
              .select({ id: groups.id, name: groups.name })
              .from(groups)
              .where(inArray(groups.id, [...groupIds]))
          ).map((group) => [group.id, group.name])
        : [],
    );
    const circle = (groupId: string) => groupNames.get(groupId) ?? "a circle";
    const membershipHref = (groupId: string) => `/groups/membership?groupId=${groupId}`;
    const directoryHref = (groupId: string) => `/members/directory?groupId=${groupId}`;

    const drafts: Draft[] = [];

    for (const payment of payments) {
      const mine = payment.memberId === userId;
      const method = paymentMethods[payment.paymentMethod] ?? "Payment";
      drafts.push(
        mine
          ? {
              key: `payment:${payment.id}`,
              category: "Contributions",
              title: `Your ${naira(payment.amountKobo)} payment was recorded`,
              message: `${method} payment to ${circle(payment.groupId)}, recorded by ${payment.recordedByName}.`,
              occurredAt: payment.createdAt,
              href: membershipHref(payment.groupId),
            }
          : {
              key: `payment:${payment.id}`,
              category: "Contributions",
              title: `${naira(payment.amountKobo)} received from ${payment.memberName}`,
              message: `${method} payment to ${circle(payment.groupId)}, recorded by ${payment.recordedByName}.`,
              occurredAt: payment.createdAt,
              href: "/contributions",
            },
      );
    }

    for (const reversal of reversals) {
      const mine = reversal.memberId === userId;
      drafts.push({
        key: `reversal:${reversal.id}`,
        category: "Contributions",
        title: mine
          ? `Your ${naira(reversal.amountKobo)} payment was reversed`
          : `${naira(reversal.amountKobo)} payment from ${reversal.memberName ?? "a former member"} reversed`,
        message: mine
          ? `The organizer of ${circle(reversal.groupId)} reversed this payment, so it no longer counts towards your dues.`
          : `The payment no longer counts towards ${circle(reversal.groupId)}.`,
        occurredAt: reversal.createdAt,
        href: mine ? membershipHref(reversal.groupId) : "/contributions",
      });
    }

    for (const join of joins) {
      drafts.push({
        key: `joined:${join.id}`,
        category: "Members",
        title: `${join.memberName} joined ${circle(join.groupId)}`,
        message: "They accepted the invitation and can now see their dues and payout date.",
        occurredAt: join.joinedAt,
        href: directoryHref(join.groupId),
      });
    }

    // Organizers get one alert per circle and due date, listing who owes.
    const overdueByCircle = new Map<string, { groupId: string; dueDate: string; occurredAt: Date; names: string[] }>();
    for (const due of dues) {
      const overdueOn = addDays(due.dueDate, due.gracePeriodDays + 1);
      const isOverdue = overdueOn <= today;
      if (due.memberId === userId) {
        if (isOverdue) {
          drafts.push({
            key: `overdue:${due.id}`,
            category: "Contributions",
            title: `Your ${naira(due.expectedAmountKobo)} contribution is overdue`,
            message: `It was due on ${shortDate(due.dueDate)} for ${circle(due.groupId)}${due.status === "partially_paid" ? ", and part of it is still unpaid" : ""}.`,
            occurredAt: morningOf(overdueOn, due.createdAt),
            href: membershipHref(due.groupId),
          });
        } else if (due.dueDate >= today) {
          drafts.push({
            key: `due-soon:${due.id}`,
            category: "Contributions",
            title: `${naira(due.expectedAmountKobo)} due ${due.dueDate === today ? "today" : `on ${shortDate(due.dueDate)}`}`,
            message: `Your contribution to ${circle(due.groupId)}${due.status === "partially_paid" ? " is partly paid. Pay the rest" : " is coming up. Pay"} before ${shortDate(addDays(due.dueDate, due.gracePeriodDays))} to stay on track.`,
            occurredAt: morningOf(addDays(due.dueDate, -DUE_SOON_DAYS), due.createdAt),
            href: membershipHref(due.groupId),
          });
        }
      } else if (isOverdue && managed.has(due.groupId)) {
        const id = `${due.groupId}:${due.dueDate}`;
        const occurredAt = morningOf(overdueOn, due.createdAt);
        const entry = overdueByCircle.get(id) ?? { groupId: due.groupId, dueDate: due.dueDate, occurredAt, names: [] };
        if (occurredAt > entry.occurredAt) entry.occurredAt = occurredAt;
        entry.names.push(due.memberName);
        overdueByCircle.set(id, entry);
      }
    }
    for (const [id, entry] of overdueByCircle) {
      const count = entry.names.length;
      drafts.push({
        key: `overdue-circle:${id}`,
        category: "Contributions",
        title: `${count} ${count === 1 ? "member is" : "members are"} overdue in ${circle(entry.groupId)}`,
        message: `${people(entry.names.sort())} ${count === 1 ? "hasn't" : "haven't"} paid in full for ${shortDate(entry.dueDate)}.`,
        occurredAt: entry.occurredAt,
        href: directoryHref(entry.groupId),
      });
    }

    for (const payout of payouts) {
      const mine = payout.memberId === userId;
      drafts.push({
        key: `payout:${payout.id}`,
        category: "Payouts",
        title: mine
          ? `You received your ${naira(payout.amountKobo)} payout`
          : `${naira(payout.amountKobo)} paid out to ${payout.memberName}`,
        message: `${paymentMethods[payout.paymentMethod] ?? "Payout"} from ${circle(payout.groupId)}.`,
        occurredAt: payout.createdAt,
        href: mine ? membershipHref(payout.groupId) : "/payouts",
      });
    }

    for (const schedule of upcomingPayouts) {
      const mine = schedule.memberId === userId;
      const late = schedule.scheduledDate < today;
      if (!mine && !managed.has(schedule.groupId)) continue;
      const when = schedule.scheduledDate === today ? "today" : `on ${shortDate(schedule.scheduledDate)}`;
      drafts.push(
        late
          ? {
              key: `payout-late:${schedule.id}`,
              category: "Payouts",
              title: mine
                ? `Your ${naira(schedule.expectedAmountKobo)} payout hasn't been recorded yet`
                : `Payout to ${schedule.memberName} is late`,
              message: mine
                ? `It was scheduled for ${shortDate(schedule.scheduledDate)} from ${circle(schedule.groupId)}. Check with your organizer.`
                : `${naira(schedule.expectedAmountKobo)} from ${circle(schedule.groupId)} was due on ${shortDate(schedule.scheduledDate)} (position #${schedule.payoutPosition}).`,
              occurredAt: morningOf(addDays(schedule.scheduledDate, 1), schedule.createdAt),
              href: mine ? membershipHref(schedule.groupId) : "/payouts",
            }
          : {
              key: `payout-soon:${schedule.id}`,
              category: "Payouts",
              title: mine
                ? `Your ${naira(schedule.expectedAmountKobo)} payout is due ${when}`
                : `Payout to ${schedule.memberName} due ${when}`,
              message: mine
                ? `You're position #${schedule.payoutPosition} in ${circle(schedule.groupId)}.`
                : `${naira(schedule.expectedAmountKobo)} from ${circle(schedule.groupId)} (position #${schedule.payoutPosition}).`,
              occurredAt: morningOf(addDays(schedule.scheduledDate, -PAYOUT_SOON_DAYS), schedule.createdAt),
              href: mine ? membershipHref(schedule.groupId) : "/payouts",
            },
      );
    }

    drafts.push(...(await this.supportDrafts(userId, since)));

    return drafts.filter((draft) => draft.occurredAt >= since);
  }

  /**
   * Support: replies from the team on the user's own requests and, for the
   * support team, new requests and follow-ups from everyone else.
   */
  private async supportDrafts(userId: string, since: Date): Promise<Draft[]> {
    const author = alias(users, "author");
    const base = this.db
      .select({
        id: supportMessages.id,
        ticketId: supportTickets.id,
        reference: supportTickets.reference,
        subject: supportTickets.subject,
        ownerId: supportTickets.userId,
        fromSupport: supportMessages.fromSupport,
        body: supportMessages.body,
        createdAt: supportMessages.createdAt,
        ticketCreatedAt: supportTickets.createdAt,
        authorName: author.fullName,
        authorId: supportMessages.authorId,
      })
      .from(supportMessages)
      .innerJoin(supportTickets, eq(supportTickets.id, supportMessages.ticketId))
      .innerJoin(author, eq(author.id, supportMessages.authorId));
    const admins = supportAdminEmails(this.config);
    const me = admins.size
      ? await this.db.query.users.findFirst({ columns: { email: true }, where: eq(users.id, userId) })
      : undefined;
    const isSupportTeam = Boolean(me?.email && admins.has(me.email.toLowerCase()));

    const rows = await base
      .where(and(
        gte(supportMessages.createdAt, since),
        ne(supportMessages.authorId, userId),
        isSupportTeam
          ? or(eq(supportTickets.userId, userId), eq(supportMessages.fromSupport, false))
          : and(eq(supportTickets.userId, userId), eq(supportMessages.fromSupport, true)),
      ))
      .orderBy(desc(supportMessages.createdAt))
      .limit(LIMIT);
    const preview = (text: string) => (text.length > 140 ? `${text.slice(0, 137)}…` : text);
    return rows.map((row) => {
      const mine = row.ownerId === userId;
      // The opening message is written in the same transaction as its request.
      const opening = row.createdAt.getTime() === row.ticketCreatedAt.getTime();
      return {
        key: `${mine ? "support-reply" : "support-message"}:${row.id}`,
        category: "Support" as const,
        title: mine
          ? `AjoFlow Support replied to ${row.reference}`
          : opening ? `New support request ${row.reference}` : `${row.authorName} replied on ${row.reference}`,
        message: mine ? preview(row.body) : `${row.authorName}: ${preview(opening ? row.subject : row.body)}`,
        occurredAt: row.createdAt,
        href: `/help/request?id=${row.ticketId}`,
      };
    });
  }
}
