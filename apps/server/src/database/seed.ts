import * as bcrypt from "bcryptjs";
import { eq, inArray, like } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { randomBytes, randomUUID } from "node:crypto";
import { Pool } from "pg";
import { todayInLagos } from "../contributions/next-due-date.js";
import { buildPoolConfig } from "./database.config.js";
import type { Transaction as Tx } from "./database.module.js";
import * as schema from "./schema.js";
import {
  businessMemberships,
  businesses,
  contributionDues,
  contributionPlans,
  contributionRecords,
  groupMembers,
  groups,
  ledgerEntries,
  payoutRecords,
  payoutSchedules,
  subscriptionPayments,
  users,
} from "./schema.js";

// Fills the database with demo organizers, members, circles, dues,
// contributions and payouts, dated around today. Run with `pnpm db:seed`.
//
// Every seeded account signs in with SEED_PASSWORD. Seeded emails use the
// reserved `.test` domain, so they can't collide with a real person's account,
// and the script only ever changes accounts on that domain.
//
// - Targets a local database unless `--allow-remote` is passed.
// - If the demo data is already there, it only resets the demo passwords.
//   Pass `--reset` to delete the demo data and create it again.

const SEED_PASSWORD = "Password123!";
const SEED_DOMAIN = "ajoflow.test";
const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "::1"]);

type Frequency = "weekly" | "biweekly" | "monthly";
type PaymentMethod = "cash" | "bank_transfer";

const env = (key: string) => process.env[key];
const args = new Set(process.argv.slice(2));

// ---------------------------------------------------------------- dates

const DAY_MS = 24 * 60 * 60 * 1000;
const toUtc = (date: string) => Date.parse(`${date}T00:00:00Z`);
const toDate = (time: number) => new Date(time).toISOString().slice(0, 10);
const addDays = (date: string, days: number) => toDate(toUtc(date) + days * DAY_MS);
const addMonths = (date: string, months: number, day: number) => {
  const d = new Date(toUtc(date));
  const target = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + months, 1));
  const daysInMonth = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(day, daysInMonth));
  return toDate(target.getTime());
};
/** A Lagos (UTC+1) time on the given date, never later than now. */
const lagosTime = (date: string, hour: number, minute: number) => {
  const time = Date.parse(`${date}T${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}:00+01:00`);
  return new Date(Math.min(time, Date.now() - 10 * 60 * 1000));
};

const today = todayInLagos();
const thisMonth = `${today.slice(0, 7)}-01`;
/** The first of the month `offset` months from this month. */
const monthsAgo = (offset: number) => addMonths(thisMonth, -offset, 1);
/** The Monday on or before the given date. */
const mondayOnOrBefore = (date: string) => addDays(date, -((new Date(toUtc(date)).getUTCDay() + 6) % 7));

// --------------------------------------------------------- deterministic

// A fixed-seed generator, so every run produces the same demo story.
function generator(seed: number) {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const random = generator(20_261_221);
const pick = <T>(items: readonly T[]): T => items[Math.floor(random() * items.length)]!;
const between = (min: number, max: number) => min + Math.floor(random() * (max - min + 1));

// ------------------------------------------------------------------ people

const naira = (amount: number) => String(amount * 100);
const email = (name: string) => `${name.split(" ")[0]!.toLowerCase()}@${SEED_DOMAIN}`;

const ORGANIZERS = ["Adaeze Okafor", "Tunde Bakare", "Ngozi Eze"] as const;
const MEMBERS = [
  "Chinedu Obi", "Funmilayo Adeyemi", "Ibrahim Musa", "Kemi Alade", "Emeka Nwosu",
  "Halima Bello", "Segun Ogunleye", "Amaka Chukwu", "Yusuf Abdullahi", "Bisi Akande",
  "Chioma Nnaji", "Olumide Ajayi", "Zainab Lawal", "Tobi Oyelaran", "Ifeoma Uche",
  "Musa Garba", "Precious Etim", "Gbenga Salami",
] as const;
/** Signs in to an account with no business and no circles: the welcome screens. */
const NEWCOMER = "Dayo Afolabi";

type Person = (typeof ORGANIZERS)[number] | (typeof MEMBERS)[number] | typeof NEWCOMER;

// ------------------------------------------------------------------ circles

interface CircleSpec {
  organizer: (typeof ORGANIZERS)[number];
  name: string;
  description: string;
  groupType: "rotational_ajo" | "fixed_savings" | "general_contribution" | "cooperative";
  status: "draft" | "active" | "paused";
  maxMembers: number;
  paymentMethod: "cash" | "bank_transfer" | "both";
  members: readonly Person[];
  plan?: {
    amount: number;
    frequency: Frequency;
    startDate: string;
    dueDay: number;
    gracePeriodDays: number;
    /** Paused plans stop creating dues after this date. */
    pausedFrom?: string;
  };
  /** Rotational circles pay one member the pot each period, on this day of the month. */
  payoutDay?: number;
  /** Members who fall behind: [member, periods from the end] → "partial" or "unpaid". */
  arrears?: ReadonlyArray<[Person, number, "partial" | "unpaid"]>;
}

const CIRCLES: CircleSpec[] = [
  {
    organizer: "Adaeze Okafor",
    name: "Balogun Market Monthly Ajo",
    description: "Traders at Balogun Market saving together. One member takes the pot each month.",
    groupType: "rotational_ajo",
    status: "active",
    maxMembers: 10,
    paymentMethod: "both",
    members: MEMBERS.slice(0, 10),
    plan: { amount: 50_000, frequency: "monthly", startDate: monthsAgo(5), dueDay: 5, gracePeriodDays: 3 },
    payoutDay: 25,
    arrears: [
      ["Kemi Alade", 0, "unpaid"],
      ["Kemi Alade", 1, "partial"],
      ["Emeka Nwosu", 0, "unpaid"],
      ["Bisi Akande", 0, "partial"],
      ["Segun Ogunleye", 2, "unpaid"],
    ],
  },
  {
    organizer: "Adaeze Okafor",
    name: "Yaba Tech Hub Weekly Savings",
    description: "Weekly savings for the developers and designers at the Yaba hub, paid out at the end of the year.",
    groupType: "fixed_savings",
    status: "active",
    maxMembers: 15,
    paymentMethod: "bank_transfer",
    members: ["Chinedu Obi", "Chioma Nnaji", "Olumide Ajayi", "Zainab Lawal", "Tobi Oyelaran", "Ifeoma Uche", "Musa Garba", "Precious Etim"],
    plan: { amount: 10_000, frequency: "weekly", startDate: mondayOnOrBefore(addDays(today, -7 * 11)), dueDay: 1, gracePeriodDays: 2 },
    arrears: [
      ["Tobi Oyelaran", 0, "unpaid"],
      ["Tobi Oyelaran", 1, "unpaid"],
      ["Musa Garba", 0, "partial"],
    ],
  },
  {
    organizer: "Adaeze Okafor",
    name: "Surulere Estate Cooperative",
    description: "Residents' cooperative for estate repairs. Paused while the committee agrees the next project.",
    groupType: "cooperative",
    status: "paused",
    maxMembers: 20,
    paymentMethod: "both",
    members: ["Funmilayo Adeyemi", "Emeka Nwosu", "Gbenga Salami", "Chioma Nnaji", "Segun Ogunleye", "Zainab Lawal"],
    plan: { amount: 25_000, frequency: "monthly", startDate: monthsAgo(3), dueDay: 10, gracePeriodDays: 5, pausedFrom: monthsAgo(0) },
    arrears: [["Gbenga Salami", 0, "unpaid"]],
  },
  {
    organizer: "Adaeze Okafor",
    name: "December Owambe Fund",
    description: "Pooling for the end-of-year party. Not open to members yet.",
    groupType: "general_contribution",
    status: "draft",
    maxMembers: 30,
    paymentMethod: "both",
    members: [],
  },
  {
    organizer: "Tunde Bakare",
    name: "Bodija Traders Esusu",
    description: "Monthly esusu for traders at Bodija Market.",
    groupType: "rotational_ajo",
    status: "active",
    maxMembers: 8,
    paymentMethod: "both",
    // Adaeze organizes her own circles and is a member here, last in the payout rotation.
    members: ["Ibrahim Musa", "Kemi Alade", "Halima Bello", "Amaka Chukwu", "Tobi Oyelaran", "Musa Garba", "Gbenga Salami", "Adaeze Okafor"],
    plan: { amount: 30_000, frequency: "monthly", startDate: monthsAgo(6), dueDay: 3, gracePeriodDays: 2 },
    payoutDay: 20,
    arrears: [
      ["Halima Bello", 0, "partial"],
      ["Gbenga Salami", 0, "unpaid"],
    ],
  },
  {
    organizer: "Tunde Bakare",
    name: "Ibadan Teachers Thrift",
    description: "Teachers saving towards the new school session.",
    groupType: "fixed_savings",
    status: "active",
    maxMembers: 12,
    paymentMethod: "bank_transfer",
    members: ["Chinedu Obi", "Yusuf Abdullahi", "Bisi Akande", "Ifeoma Uche", "Precious Etim"],
    plan: { amount: 15_000, frequency: "biweekly", startDate: mondayOnOrBefore(addDays(today, -14 * 4)), dueDay: 1, gracePeriodDays: 3 },
    arrears: [["Yusuf Abdullahi", 0, "unpaid"]],
  },
];

const BUSINESSES: Record<(typeof ORGANIZERS)[number], { name: string; location: string; description: string }> = {
  "Adaeze Okafor": { name: "Okafor Thrift & Savings", location: "Lagos", description: "Community savings circles across Lagos." },
  "Tunde Bakare": { name: "Bakare Cooperative Society", location: "Ibadan", description: "Esusu and thrift groups for traders and teachers in Ibadan." },
  "Ngozi Eze": { name: "Eze Women's Forum", location: "Enugu", description: "A new forum that hasn't created a circle yet." },
};

// ------------------------------------------------------------------ periods

/** The (periodStart, dueDate) pairs from the plan's start up to today. */
function periods(plan: NonNullable<CircleSpec["plan"]>): Array<{ periodStart: string; dueDate: string }> {
  const result: Array<{ periodStart: string; dueDate: string }> = [];
  const last = plan.pausedFrom ? addDays(plan.pausedFrom, -1) : today;
  for (let index = 0; index < 120; index++) {
    const period =
      plan.frequency === "monthly"
        ? { periodStart: addMonths(plan.startDate, index, 1), dueDate: addMonths(plan.startDate, index, plan.dueDay) }
        : (() => {
            const start = addDays(plan.startDate, index * (plan.frequency === "weekly" ? 7 : 14));
            return { periodStart: start, dueDate: start };
          })();
    if (period.periodStart > last) break;
    result.push(period);
  }
  return result;
}

// --------------------------------------------------------------------- run

function targetHost(): string {
  const url = env("DATABASE_URL");
  if (url) return new URL(url.trim().replace(/^(["'])(.*)\1$/, "$2")).hostname;
  return env("DB_HOST") ?? "localhost";
}

async function removeSeedData(tx: Tx): Promise<void> {
  const seedUsers = await tx.select({ id: users.id }).from(users).where(like(users.email, `%@${SEED_DOMAIN}`));
  if (seedUsers.length === 0) return;
  const ids = seedUsers.map((user) => user.id);
  // Deleting a business cascades to its circles and everything in them.
  await tx.delete(businesses).where(inArray(businesses.ownerId, ids));
  await tx.delete(users).where(inArray(users.id, ids));
}

async function seed(tx: Tx, passwordHash: string) {
  const userIds = new Map<Person, string>();
  const everyone: Person[] = [...ORGANIZERS, ...MEMBERS, NEWCOMER];
  const joinedAt = new Date(toUtc(monthsAgo(7)));
  await tx.insert(users).values(
    everyone.map((fullName) => {
      const id = randomUUID();
      userIds.set(fullName, id);
      return {
        id,
        fullName,
        email: email(fullName),
        phone: null,
        passwordHash,
        status: "active" as const,
        emailVerifiedAt: joinedAt,
        createdAt: fullName === NEWCOMER ? new Date(toUtc(addDays(today, -1))) : joinedAt,
      };
    }),
  );
  const userId = (person: Person) => userIds.get(person)!;

  const businessIds = new Map<string, string>();
  for (const organizer of ORGANIZERS) {
    const details = BUSINESSES[organizer];
    const id = randomUUID();
    businessIds.set(organizer, id);
    await tx.insert(businesses).values({
      id,
      name: details.name,
      slug: `${details.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")}-${randomBytes(3).toString("hex")}`,
      ownerId: userId(organizer),
      businessType: "savings_group",
      description: details.description,
      location: details.location,
      email: email(organizer),
      status: "active",
      createdAt: joinedAt,
      // Adaeze pays for Professional (renewing in 20 days); Tunde stays on
      // Starter, running more circles than it allows from before it lapsed.
      ...(organizer === "Adaeze Okafor" && {
        plan: "professional" as const,
        planExpiresAt: new Date(Date.now() + 20 * DAY_MS),
        settlementBankName: "GTBank",
        settlementAccountNumber: "0123456789",
        settlementAccountName: details.name,
      }),
    });
    if (organizer === "Adaeze Okafor") {
      const now = Date.now();
      await tx.insert(subscriptionPayments).values([40, 10].map((daysAgo) => ({
        businessId: id,
        userId: userId(organizer),
        plan: "professional" as const,
        amountKobo: "250000",
        reference: `AJF-SUB-${randomBytes(8).toString("hex").toUpperCase()}`,
        status: "paid" as const,
        periodStart: new Date(now - daysAgo * DAY_MS),
        periodEnd: new Date(now - daysAgo * DAY_MS + 30 * DAY_MS),
        paidAt: new Date(now - daysAgo * DAY_MS),
        createdAt: new Date(now - daysAgo * DAY_MS),
      })));
    }
    await tx.insert(businessMemberships).values({
      id: randomUUID(),
      businessId: id,
      userId: userId(organizer),
      role: "owner",
      status: "active",
      createdAt: joinedAt,
    });
  }

  const totals = { groups: 0, members: 0, dues: 0, contributions: 0, schedules: 0, payouts: 0 };

  for (const circle of CIRCLES) {
    const businessId = businessIds.get(circle.organizer)!;
    const organizerId = userId(circle.organizer);
    const startDate = circle.plan?.startDate ?? null;
    const createdAt = new Date(toUtc(startDate ? addDays(startDate, -10) : addDays(today, -4)));
    const groupId = randomUUID();
    await tx.insert(groups).values({
      id: groupId,
      inviteCode: `AJF-${randomBytes(4).toString("hex").toUpperCase()}`,
      businessId,
      name: circle.name,
      description: circle.description,
      maxMembers: circle.maxMembers,
      paymentMethod: circle.paymentMethod,
      groupType: circle.groupType,
      currency: "NGN",
      status: circle.status,
      startDate,
      createdById: organizerId,
      createdAt,
    });
    totals.groups++;

    if (circle.members.length > 0) {
      await tx.insert(groupMembers).values(
        circle.members.map((member, index) => ({
          id: randomUUID(),
          groupId,
          userId: userId(member),
          role: "member" as const,
          status: "active" as const,
          joinedAt: lagosTime(addDays(createdAt.toISOString().slice(0, 10), 1 + Math.min(index, 8)), between(8, 20), between(0, 59)),
        })),
      );
      totals.members += circle.members.length;
    }

    if (!circle.plan) continue;
    const plan = circle.plan;
    const planId = randomUUID();
    await tx.insert(contributionPlans).values({
      id: planId,
      groupId,
      amountKobo: naira(plan.amount),
      frequency: plan.frequency,
      startDate: plan.startDate,
      dueDay: plan.dueDay,
      gracePeriodDays: plan.gracePeriodDays,
      status: circle.status === "paused" ? "paused" : "active",
      createdAt,
    });

    const planPeriods = periods(plan);
    const arrears = new Map(
      (circle.arrears ?? []).map(([member, fromEnd, kind]) => [`${member}|${planPeriods.length - 1 - fromEnd}`, kind]),
    );

    for (const [periodIndex, period] of planPeriods.entries()) {
      for (const member of circle.members) {
        const memberId = userId(member);
        const dueId = randomUUID();
        const lateness = arrears.get(`${member}|${periodIndex}`);
        const dueHasPassed = period.dueDate <= today;
        // Most members pay on time; a few still owe for the current period.
        const paidAmount =
          lateness === "unpaid" || (!dueHasPassed && random() < 0.5)
            ? 0
            : lateness === "partial"
              ? plan.amount / 2
              : plan.amount;
        const overdue = addDays(period.dueDate, plan.gracePeriodDays) < today;
        const status =
          paidAmount >= plan.amount ? "paid" : paidAmount > 0 ? "partially_paid" : overdue ? "overdue" : "pending";

        await tx.insert(contributionDues).values({
          id: dueId,
          groupId,
          planId,
          memberId,
          periodStart: period.periodStart,
          dueDate: period.dueDate,
          expectedAmountKobo: naira(plan.amount),
          status,
          createdAt: new Date(toUtc(period.periodStart)),
        });
        totals.dues++;
        if (paidAmount === 0) continue;

        const method: PaymentMethod =
          circle.paymentMethod === "both" ? pick(["cash", "bank_transfer"] as const) : circle.paymentMethod;
        const paidOn = addDays(period.dueDate, -between(0, plan.frequency === "monthly" ? 4 : 1));
        const recordId = randomUUID();
        const recordedAt = lagosTime(paidOn < period.periodStart ? period.periodStart : paidOn, between(8, 19), between(0, 59));
        await tx.insert(contributionRecords).values({
          id: recordId,
          businessId,
          groupId,
          memberId,
          dueId,
          amountKobo: naira(paidAmount),
          paymentMethod: method,
          reference: method === "bank_transfer" ? `TRF-${randomBytes(4).toString("hex").toUpperCase()}` : null,
          notes: lateness === "partial" ? "Part payment. Balance promised next week." : null,
          recordedById: organizerId,
          recordedAt,
          status: "confirmed",
          createdAt: recordedAt,
        });
        await tx.insert(ledgerEntries).values({
          id: randomUUID(),
          businessId,
          groupId,
          memberId,
          eventType: "contribution",
          referenceType: "contribution_record",
          referenceId: recordId,
          amountKobo: naira(paidAmount),
          currency: "NGN",
          direction: "credit",
          createdById: organizerId,
          createdAt: recordedAt,
        });
        totals.contributions++;
      }
    }

    if (circle.payoutDay === undefined || plan.frequency !== "monthly") continue;
    // One member takes the whole pot each month, in joining order.
    const pot = plan.amount * circle.members.length;
    for (const [position, member] of circle.members.entries()) {
      const scheduledDate = addMonths(plan.startDate, position, circle.payoutDay);
      const scheduleId = randomUUID();
      const isPast = scheduledDate < today;
      // The most recent past payout is left unpaid: due, waiting for the organizer.
      const isLatestPast = isPast && addMonths(plan.startDate, position + 1, circle.payoutDay) >= today;
      const paid = isPast && !(isLatestPast && circle.organizer === "Tunde Bakare");
      await tx.insert(payoutSchedules).values({
        id: scheduleId,
        groupId,
        memberId: userId(member),
        payoutPosition: position + 1,
        scheduledDate,
        expectedAmountKobo: naira(pot),
        status: paid ? "paid" : isPast ? "due" : "scheduled",
        createdAt,
      });
      totals.schedules++;
      if (!paid) continue;

      const recordId = randomUUID();
      const paidAt = lagosTime(scheduledDate, between(10, 16), between(0, 59));
      await tx.insert(payoutRecords).values({
        id: recordId,
        scheduleId,
        amountKobo: naira(pot),
        paymentDate: scheduledDate,
        paymentMethod: "bank_transfer",
        reference: `PAY-${randomBytes(4).toString("hex").toUpperCase()}`,
        recordedById: organizerId,
        status: "recorded",
        createdAt: paidAt,
      });
      await tx.insert(ledgerEntries).values({
        id: randomUUID(),
        businessId,
        groupId,
        memberId: userId(member),
        eventType: "payout",
        referenceType: "payout_record",
        referenceId: recordId,
        amountKobo: naira(pot),
        currency: "NGN",
        direction: "debit",
        createdById: organizerId,
        createdAt: paidAt,
      });
      totals.payouts++;
    }
  }

  return { accounts: everyone.length, ...totals };
}

async function main(): Promise<void> {
  const host = targetHost();
  if (!LOCAL_HOSTS.has(host) && !args.has("--allow-remote")) {
    console.error(
      `Refusing to seed ${host}: it isn't a local database. Pass --allow-remote to seed it anyway, or run with DATABASE_URL= to use the local DB_* settings.`,
    );
    process.exitCode = 1;
    return;
  }

  const pool = new Pool({ ...buildPoolConfig(env), max: 1 });
  const db = drizzle({ client: pool, schema });
  try {
    const passwordHash = await bcrypt.hash(SEED_PASSWORD, 12);
    const existing = await db.$count(users, like(users.email, `%@${SEED_DOMAIN}`));

    if (existing > 0 && !args.has("--reset")) {
      await db.update(users).set({ passwordHash }).where(like(users.email, `%@${SEED_DOMAIN}`));
      console.log(
        `Demo data is already in ${host}. Reset the password of its ${existing} accounts to ${SEED_PASSWORD}. Pass --reset to delete and recreate it.`,
      );
      return;
    }

    const totals = await db.transaction(async (tx) => {
      await removeSeedData(tx);
      return seed(tx, passwordHash);
    });

    const [organizer] = await db
      .select({ email: users.email })
      .from(users)
      .where(eq(users.email, email(ORGANIZERS[0])));
    console.log(`Seeded ${host}:`, totals);
    console.log(`Every demo account signs in with ${SEED_PASSWORD}. Try ${organizer?.email}.`);
    console.log(`Organizers: ${ORGANIZERS.map(email).join(", ")}`);
    console.log(`Members: ${MEMBERS.map(email).join(", ")}`);
    console.log(`No circles yet: ${email(NEWCOMER)}`);
  } finally {
    await pool.end();
  }
}

main().catch((error: unknown) => {
  const cause = (error as { cause?: { message?: string } }).cause?.message;
  console.error("Seeding failed:", error instanceof Error ? error.message.split("\nparams:")[0] : error, cause ? `\nCaused by: ${cause}` : "");
  process.exitCode = 1;
});
