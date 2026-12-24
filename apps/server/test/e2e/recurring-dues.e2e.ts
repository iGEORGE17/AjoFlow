import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { DUES_CREATED_AHEAD_DAYS } from "../../src/contributions/dues-sync.js";
import { addDays, nextDueDate, planPeriods, todayInLagos } from "../../src/contributions/next-due-date.js";
import { registerUser, startTestApp, type TestApp, type TestUser } from "./harness.js";

interface Due {
  id: string;
  member: { id: string };
  dueDate: string;
  status: string;
}

// Dues are created as each period of a plan comes round, not only for the
// first one, and a member who joins later owes only from the day they joined.
describe("recurring dues", () => {
  let app: TestApp;
  let owner: TestUser;
  let early: TestUser; // in the circle before the plan was set up
  let late: TestUser; // joins by invitation today
  let groupId: string;
  let inviteCode: string;
  let businessId: string;

  const today = todayInLagos();
  // The 1st of the month three months ago, due on the 5th with two days' grace.
  const startDate = (() => {
    const date = new Date(`${today.slice(0, 7)}-01T00:00:00Z`);
    date.setUTCMonth(date.getUTCMonth() - 3);
    return date.toISOString().slice(0, 10);
  })();
  const plan = { frequency: "monthly" as const, startDate, dueDay: 5 };
  // Dues exist up to a week ahead, and always up to the next due date.
  const ahead = addDays(today, DUES_CREATED_AHEAD_DAYS);
  const next = nextDueDate(plan, today)!;
  const expectedPeriods = planPeriods(plan, next > ahead ? next : ahead);

  const dues = async (asUser: TestUser = owner, id = groupId) => {
    const response = await app.api<Due[]>("GET", `/groups/${id}/dues`, { token: asUser.token });
    assert.equal(response.status, 200);
    return response.data;
  };
  const datesFor = (list: Due[], user: TestUser) =>
    list.filter((due) => due.member.id === user.id).map((due) => due.dueDate);

  before(async () => {
    app = await startTestApp();
    [owner, early, late] = await Promise.all([
      registerUser(app, "Owner"),
      registerUser(app, "Early"),
      registerUser(app, "Late"),
    ]);
    const business = await app.api("POST", "/businesses", { token: owner.token, body: { name: "Rolling Co" } });
    businessId = business.data.id;
    const group = await app.api("POST", "/groups", {
      token: owner.token,
      body: { businessId, name: "Rolling Circle", groupType: "rotational_ajo", status: "active" },
    });
    groupId = group.data.id;
    inviteCode = group.data.inviteCode;
    await app.api("POST", `/groups/${groupId}/members`, { token: owner.token, body: { userId: early.id } });
    const created = await app.api("POST", `/groups/${groupId}/contribution-plans`, {
      token: owner.token,
      body: { amountKobo: 200000, ...plan, gracePeriodDays: 2 },
    });
    assert.equal(created.status, 201);
  });
  after(async () => {
    await app?.close();
  });

  it("creates a due for every period since the start", async () => {
    assert.ok(expectedPeriods.length >= 3);
    assert.deepEqual(datesFor(await dues(), early), expectedPeriods.map((period) => period.dueDate));
  });

  it("doesn't add duplicates when read again", async () => {
    const first = await dues();
    const second = await dues();
    assert.equal(second.length, first.length);
    const { rows } = await app.sql.query<{ count: string }>(
      `SELECT count(*) FROM contribution_dues WHERE "groupId" = $1`,
      [groupId],
    );
    assert.equal(Number(rows[0]!.count), first.length);
  });

  it("marks unpaid dues overdue after the grace period", async () => {
    for (const due of (await dues()).filter((item) => item.member.id === early.id)) {
      assert.equal(due.status, addDays(due.dueDate, 2) < today ? "overdue" : "pending", due.dueDate);
    }
  });

  it("gives a member who joins later only the dues from the day they joined", async () => {
    const joined = await app.api("POST", `/groups/invitations/${inviteCode}/accept`, { token: late.token, body: {} });
    assert.equal(joined.status, 201);
    const lateDates = datesFor(await dues(), late);
    assert.deepEqual(
      lateDates,
      expectedPeriods.filter((period) => period.dueDate >= today).map((period) => period.dueDate),
    );
    assert.ok(datesFor(await dues(late), late).every((date) => date >= today));
  });

  it("creates no dues in a paused circle", async () => {
    // A second running circle needs more than the Starter plan.
    await app.sql.query(`UPDATE businesses SET plan = 'professional', "planExpiresAt" = now() + interval '30 days' WHERE id = $1`, [businessId]);
    const paused = await app.api("POST", "/groups", {
      token: owner.token,
      body: { businessId, name: "Paused Circle", groupType: "cooperative", status: "paused" },
    });
    await app.api("POST", `/groups/${paused.data.id}/members`, { token: owner.token, body: { userId: early.id } });
    await app.api("POST", `/groups/${paused.data.id}/contribution-plans`, {
      token: owner.token,
      body: { amountKobo: 100000, ...plan },
    });
    assert.deepEqual(await dues(owner, paused.data.id), []);
  });

  it("counts only dues that have fallen due in the group summary", async () => {
    const summary = await app.api("GET", `/groups/${groupId}/summary`, { token: owner.token });
    const due = (await dues()).filter((item) => item.dueDate <= today).length;
    assert.equal(summary.data.expectedContributionsKobo, String(due * 200000));
  });
});
