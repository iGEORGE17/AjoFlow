import { relations } from "drizzle-orm";
import {
  boolean,
  customType,
  date,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";

// Column names are the camelCase property names (quoted in SQL), matching the
// API's field names.
//
// Every table calls .enableRLS(): Supabase exposes the `public` schema through
// its Data API using the public publishable key, and RLS with no policies
// blocks that. The server connects as the table owner, which bypasses RLS.
// test/schema.spec.ts fails if a table is missing it.

const id = () => uuid().primaryKey().defaultRandom();
const createdAt = () => timestamp({ withTimezone: true }).notNull().defaultNow();
const updatedAt = () =>
  timestamp({ withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date());
// Money is stored as integer kobo in `bigint` columns and handled as a decimal
// string: JavaScript numbers lose precision above 2^53, and a JS bigint can't
// be serialized to JSON. `pg` returns int8 values as strings; relations loaded
// with `with:` arrive through Postgres JSON as numbers, so convert those back.
const bigintString = customType<{ data: string; driverData: string | number }>({
  dataType: () => "bigint",
  fromDriver: (value) => String(value),
});
const kobo = () => bigintString().notNull();

export const users = pgTable("users", {
  id: id(),
  fullName: varchar({ length: 160 }).notNull(),
  email: varchar({ length: 254 }).unique(),
  phone: varchar({ length: 32 }).unique(),
  passwordHash: text().notNull(),
  status: varchar({ length: 16, enum: ["active", "inactive", "suspended"] })
    .notNull()
    .default("active"),
  emailVerifiedAt: timestamp({ withTimezone: true }),
  phoneVerifiedAt: timestamp({ withTimezone: true }),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}).enableRLS();

export const refreshTokens = pgTable("refresh_tokens", {
  id: id(),
  userId: uuid()
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  tokenHash: varchar({ length: 64 }).notNull().unique(),
  expiresAt: timestamp({ withTimezone: true }).notNull(),
  revokedAt: timestamp({ withTimezone: true }),
  /** The browser or app that holds the session, shown on the Settings page. */
  userAgent: varchar({ length: 300 }),
  createdAt: createdAt(),
}).enableRLS();

/**
 * Sign-in and password-reset attempts, kept briefly so repeated failures for
 * one account can be slowed down. Stored in the database because serverless
 * instances don't share memory.
 */
export const authAttempts = pgTable(
  "auth_attempts",
  {
    id: id(),
    /** What was attempted, e.g. "login" or "reset-request". */
    scope: varchar({ length: 24 }).notNull(),
    /** The normalized email, phone or user id it was for. */
    subject: varchar({ length: 254 }).notNull(),
    succeeded: boolean().notNull().default(false),
    createdAt: createdAt(),
  },
  (t) => [index().on(t.scope, t.subject, t.createdAt)],
).enableRLS();

/** One-time password reset links; only a hash of each token is stored. */
export const passwordResets = pgTable("password_resets", {
  id: id(),
  userId: uuid()
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  tokenHash: varchar({ length: 64 }).notNull().unique(),
  expiresAt: timestamp({ withTimezone: true }).notNull(),
  usedAt: timestamp({ withTimezone: true }),
  createdAt: createdAt(),
}).enableRLS();

export const businesses = pgTable("businesses", {
  id: id(),
  name: varchar({ length: 160 }).notNull(),
  slug: varchar({ length: 180 }).notNull().unique(),
  ownerId: uuid()
    .notNull()
    .references(() => users.id, { onDelete: "restrict" }),
  businessType: varchar({ length: 80 }).notNull().default("savings_group"),
  description: text(),
  phone: varchar({ length: 32 }),
  location: varchar({ length: 160 }),
  email: varchar({ length: 254 }),
  // Where members pay contributions; shown to them on My Membership.
  settlementBankName: varchar({ length: 80 }),
  settlementAccountNumber: varchar({ length: 20 }),
  settlementAccountName: varchar({ length: 160 }),
  // The workspace plan. A paid plan lapses back to Starter after planExpiresAt.
  plan: varchar({ length: 16, enum: ["starter", "professional", "business"] })
    .notNull()
    .default("starter"),
  planExpiresAt: timestamp({ withTimezone: true }),
  status: varchar({ length: 16, enum: ["active", "inactive"] })
    .notNull()
    .default("active"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}).enableRLS();

export const businessMemberships = pgTable(
  "business_memberships",
  {
    id: id(),
    businessId: uuid()
      .notNull()
      .references(() => businesses.id, { onDelete: "cascade" }),
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    role: varchar({ length: 16, enum: ["owner", "admin", "staff", "viewer"] }).notNull(),
    status: varchar({ length: 16, enum: ["active", "invited", "suspended"] })
      .notNull()
      .default("active"),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex().on(t.businessId, t.userId)],
).enableRLS();

export const groups = pgTable("groups", {
  id: id(),
  inviteCode: varchar({ length: 12 }).notNull().unique(),
  businessId: uuid()
    .notNull()
    .references(() => businesses.id, { onDelete: "cascade" }),
  name: varchar({ length: 160 }).notNull(),
  description: text(),
  maxMembers: integer().notNull().default(12),
  paymentMethod: varchar({ length: 16, enum: ["cash", "bank_transfer", "both"] })
    .notNull()
    .default("both"),
  groupType: varchar({
    length: 32,
    enum: ["rotational_ajo", "fixed_savings", "general_contribution", "cooperative"],
  })
    .notNull()
    .default("general_contribution"),
  currency: varchar({ length: 3 }).notNull().default("NGN"),
  status: varchar({
    length: 16,
    enum: ["draft", "active", "paused", "completed", "archived"],
  })
    .notNull()
    .default("draft"),
  startDate: date(),
  endDate: date(),
  createdById: uuid()
    .notNull()
    .references(() => users.id),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}).enableRLS();

export const groupMembers = pgTable(
  "group_members",
  {
    id: id(),
    groupId: uuid()
      .notNull()
      .references(() => groups.id, { onDelete: "cascade" }),
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    role: varchar({ length: 16, enum: ["member", "organizer"] })
      .notNull()
      .default("member"),
    status: varchar({
      length: 16,
      enum: ["invited", "active", "suspended", "left", "removed"],
    })
      .notNull()
      .default("active"),
    joinedAt: createdAt(),
  },
  (t) => [uniqueIndex().on(t.groupId, t.userId)],
).enableRLS();

export const contributionPlans = pgTable("contribution_plans", {
  id: id(),
  groupId: uuid()
    .notNull()
    .references(() => groups.id, { onDelete: "cascade" }),
  amountKobo: kobo(),
  frequency: varchar({
    length: 16,
    enum: ["daily", "weekly", "biweekly", "monthly", "custom"],
  })
    .notNull()
    .default("monthly"),
  startDate: date().notNull(),
  dueDay: integer().notNull().default(1),
  gracePeriodDays: integer().notNull().default(0),
  status: varchar({ length: 16, enum: ["active", "paused", "cancelled"] })
    .notNull()
    .default("active"),
  createdAt: createdAt(),
}).enableRLS();

export const contributionDues = pgTable(
  "contribution_dues",
  {
    id: id(),
    groupId: uuid()
      .notNull()
      .references(() => groups.id, { onDelete: "cascade" }),
    planId: uuid()
      .notNull()
      .references(() => contributionPlans.id, { onDelete: "cascade" }),
    memberId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    periodStart: date().notNull(),
    dueDate: date().notNull(),
    expectedAmountKobo: kobo(),
    status: varchar({
      length: 16,
      enum: ["pending", "partially_paid", "paid", "overdue", "waived", "cancelled"],
    })
      .notNull()
      .default("pending"),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex().on(t.planId, t.memberId, t.periodStart)],
).enableRLS();

export const contributionRecords = pgTable(
  "contribution_records",
  {
    id: id(),
    businessId: uuid()
      .notNull()
      .references(() => businesses.id, { onDelete: "cascade" }),
    groupId: uuid()
      .notNull()
      .references(() => groups.id, { onDelete: "cascade" }),
    memberId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    dueId: uuid().references(() => contributionDues.id, { onDelete: "set null" }),
    amountKobo: kobo(),
    paymentMethod: varchar({ length: 16, enum: ["cash", "bank_transfer", "other"] }).notNull(),
    reference: varchar({ length: 160 }),
    notes: text(),
    evidenceUrl: text(),
    recordedById: uuid()
      .notNull()
      .references(() => users.id),
    recordedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    status: varchar({ length: 16, enum: ["confirmed", "reversed"] })
      .notNull()
      .default("confirmed"),
    createdAt: createdAt(),
  },
  (t) => [index().on(t.reference)],
).enableRLS();

export const ledgerEntries = pgTable(
  "ledger_entries",
  {
    id: id(),
    businessId: uuid()
      .notNull()
      .references(() => businesses.id, { onDelete: "cascade" }),
    groupId: uuid()
      .notNull()
      .references(() => groups.id, { onDelete: "cascade" }),
    memberId: uuid().references(() => users.id, { onDelete: "set null" }),
    eventType: varchar({
      length: 32,
      enum: ["contribution", "payout", "reversal", "adjustment", "waiver"],
    }).notNull(),
    referenceType: varchar({ length: 32 }).notNull(),
    referenceId: uuid().notNull(),
    amountKobo: kobo(),
    currency: varchar({ length: 3 }).notNull().default("NGN"),
    direction: varchar({ length: 8, enum: ["credit", "debit"] }).notNull(),
    reversalOfId: uuid(),
    createdById: uuid()
      .notNull()
      .references(() => users.id),
    createdAt: createdAt(),
  },
  (t) => [index().on(t.referenceId)],
).enableRLS();

export const payoutSchedules = pgTable("payout_schedules", {
  id: id(),
  groupId: uuid()
    .notNull()
    .references(() => groups.id, { onDelete: "cascade" }),
  memberId: uuid()
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  payoutPosition: integer().notNull(),
  scheduledDate: date().notNull(),
  expectedAmountKobo: kobo(),
  status: varchar({
    length: 16,
    enum: ["scheduled", "due", "paid", "delayed", "cancelled"],
  })
    .notNull()
    .default("scheduled"),
  createdAt: createdAt(),
}).enableRLS();

export const payoutRecords = pgTable("payout_records", {
  id: id(),
  scheduleId: uuid()
    .notNull()
    .references(() => payoutSchedules.id, { onDelete: "cascade" }),
  amountKobo: kobo(),
  paymentDate: date().notNull(),
  paymentMethod: varchar({ length: 16, enum: ["cash", "bank_transfer", "other"] }).notNull(),
  reference: varchar({ length: 160 }),
  notes: text(),
  recordedById: uuid()
    .notNull()
    .references(() => users.id),
  status: varchar({ length: 16, enum: ["recorded"] })
    .notNull()
    .default("recorded"),
  createdAt: createdAt(),
}).enableRLS();

export const idempotencyKeys = pgTable(
  "idempotency_keys",
  {
    id: id(),
    scope: varchar({ length: 128 }).notNull(),
    key: varchar({ length: 128 }).notNull(),
    resourceType: varchar({ length: 32 }).notNull(),
    resourceId: uuid().notNull(),
    response: jsonb(),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex().on(t.scope, t.key)],
).enableRLS();

// Notifications are worked out from the records above when they are read, so
// only their read state is stored. A notification that happened before
// `readAllAt` (set by "Mark all as read") or that has a row in
// notification_reads counts as read.
export const notificationCursors = pgTable("notification_cursors", {
  userId: uuid()
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  readAllAt: timestamp({ withTimezone: true }).notNull(),
}).enableRLS();

export const notificationReads = pgTable(
  "notification_reads",
  {
    id: id(),
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    notificationKey: varchar({ length: 120 }).notNull(),
    readAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex().on(t.userId, t.notificationKey)],
).enableRLS();

/**
 * Plan payments made through Paystack. A row is created when checkout
 * starts and marked paid once Paystack confirms the charge; each paid row
 * extends the business's plan by one month.
 */
export const subscriptionPayments = pgTable("subscription_payments", {
  id: id(),
  businessId: uuid()
    .notNull()
    .references(() => businesses.id, { onDelete: "cascade" }),
  userId: uuid()
    .notNull()
    .references(() => users.id),
  plan: varchar({ length: 16, enum: ["professional", "business"] }).notNull(),
  amountKobo: kobo(),
  currency: varchar({ length: 3 }).notNull().default("NGN"),
  reference: varchar({ length: 64 }).notNull().unique(),
  status: varchar({ length: 16, enum: ["pending", "paid", "failed"] })
    .notNull()
    .default("pending"),
  periodStart: timestamp({ withTimezone: true }),
  periodEnd: timestamp({ withTimezone: true }),
  paidAt: timestamp({ withTimezone: true }),
  createdAt: createdAt(),
}).enableRLS();

/**
 * Support requests from the Help & support page. Each is a thread of
 * messages between the person who asked and AjoFlow's support team (the
 * accounts listed in SUPPORT_ADMIN_EMAILS).
 */
export const supportTickets = pgTable(
  "support_tickets",
  {
    id: id(),
    /** Short public number, e.g. SUP-4F2A9C. */
    reference: varchar({ length: 16 }).notNull().unique(),
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    topic: varchar({ length: 24, enum: ["contributions", "payouts", "billing", "account", "other"] }).notNull(),
    subject: varchar({ length: 160 }).notNull(),
    status: varchar({ length: 16, enum: ["open", "answered", "resolved"] })
      .notNull()
      .default("open"),
    lastMessageAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    createdAt: createdAt(),
  },
  (t) => [index().on(t.userId), index().on(t.status)],
).enableRLS();

export const supportMessages = pgTable(
  "support_messages",
  {
    id: id(),
    ticketId: uuid()
      .notNull()
      .references(() => supportTickets.id, { onDelete: "cascade" }),
    authorId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    /** Written by the support team rather than the person who asked. */
    fromSupport: boolean().notNull().default(false),
    body: text().notNull(),
    createdAt: createdAt(),
  },
  (t) => [index().on(t.ticketId)],
).enableRLS();

/**
 * Notification categories a user has turned off ("payments", "dues",
 * "payouts", "members"). Muted categories are left out of their feed.
 */
export const notificationPreferences = pgTable("notification_preferences", {
  userId: uuid()
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  muted: jsonb().$type<string[]>().notNull().default([]),
  updatedAt: updatedAt(),
}).enableRLS();

// Relations power `db.query.*.findFirst/findMany({ with: ... })`. They don't
// change the database schema.

export const refreshTokensRelations = relations(refreshTokens, ({ one }) => ({
  user: one(users, { fields: [refreshTokens.userId], references: [users.id] }),
}));

export const businessesRelations = relations(businesses, ({ one }) => ({
  owner: one(users, { fields: [businesses.ownerId], references: [users.id] }),
}));

export const businessMembershipsRelations = relations(businessMemberships, ({ one }) => ({
  business: one(businesses, {
    fields: [businessMemberships.businessId],
    references: [businesses.id],
  }),
  user: one(users, { fields: [businessMemberships.userId], references: [users.id] }),
}));

export const groupsRelations = relations(groups, ({ one }) => ({
  business: one(businesses, { fields: [groups.businessId], references: [businesses.id] }),
  createdBy: one(users, { fields: [groups.createdById], references: [users.id] }),
}));

export const groupMembersRelations = relations(groupMembers, ({ one }) => ({
  group: one(groups, { fields: [groupMembers.groupId], references: [groups.id] }),
  user: one(users, { fields: [groupMembers.userId], references: [users.id] }),
}));

export const contributionDuesRelations = relations(contributionDues, ({ one }) => ({
  plan: one(contributionPlans, {
    fields: [contributionDues.planId],
    references: [contributionPlans.id],
  }),
  member: one(users, { fields: [contributionDues.memberId], references: [users.id] }),
}));

export const contributionRecordsRelations = relations(contributionRecords, ({ one }) => ({
  business: one(businesses, {
    fields: [contributionRecords.businessId],
    references: [businesses.id],
  }),
  group: one(groups, { fields: [contributionRecords.groupId], references: [groups.id] }),
  member: one(users, { fields: [contributionRecords.memberId], references: [users.id] }),
  due: one(contributionDues, {
    fields: [contributionRecords.dueId],
    references: [contributionDues.id],
  }),
  recordedBy: one(users, {
    fields: [contributionRecords.recordedById],
    references: [users.id],
  }),
}));

export const payoutSchedulesRelations = relations(payoutSchedules, ({ one }) => ({
  group: one(groups, { fields: [payoutSchedules.groupId], references: [groups.id] }),
  member: one(users, { fields: [payoutSchedules.memberId], references: [users.id] }),
}));

export const supportTicketsRelations = relations(supportTickets, ({ one, many }) => ({
  user: one(users, { fields: [supportTickets.userId], references: [users.id] }),
  messages: many(supportMessages),
}));

export const supportMessagesRelations = relations(supportMessages, ({ one }) => ({
  ticket: one(supportTickets, { fields: [supportMessages.ticketId], references: [supportTickets.id] }),
  author: one(users, { fields: [supportMessages.authorId], references: [users.id] }),
}));

export const payoutRecordsRelations = relations(payoutRecords, ({ one }) => ({
  schedule: one(payoutSchedules, {
    fields: [payoutRecords.scheduleId],
    references: [payoutSchedules.id],
  }),
  recordedBy: one(users, { fields: [payoutRecords.recordedById], references: [users.id] }),
}));
