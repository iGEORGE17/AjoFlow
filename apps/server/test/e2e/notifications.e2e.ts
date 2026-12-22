import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { todayInLagos } from "../../src/contributions/next-due-date.js";
import { registerUser, startTestApp, type TestApp, type TestUser } from "./harness.js";

interface Item {
  key: string;
  category: string;
  title: string;
  message: string;
  unread: boolean;
  href: string | null;
}

const DAY_MS = 24 * 60 * 60 * 1000;
const daysFromToday = (days: number) =>
  new Date(Date.parse(`${todayInLagos()}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);

// GET /notifications builds each user's feed from the records in their
// circles. Organizers see their circles' events; members only their own.
describe("notifications", () => {
  let app: TestApp;
  let owner: TestUser;
  let payer: TestUser; // paid their due and has a payout coming up
  let debtor: TestUser; // hasn't paid a due that is past its date
  let outsider: TestUser;
  let groupId: string;
  let businessId: string;
  let debtorMembershipId: string;

  const feed = async (user: TestUser) => {
    const response = await app.api<{ items: Item[]; unreadCount: number }>("GET", "/notifications", { token: user.token });
    assert.equal(response.status, 200);
    return response.data;
  };
  const kinds = (items: Item[]) => items.map((item) => item.key.split(":")[0]).sort();

  before(async () => {
    app = await startTestApp();
    [owner, payer, debtor, outsider] = await Promise.all([
      registerUser(app, "Owner"),
      registerUser(app, "Payer"),
      registerUser(app, "Debtor"),
      registerUser(app, "Outsider"),
    ]);
    const business = await app.api("POST", "/businesses", { token: owner.token, body: { name: "Notify Co" } });
    businessId = business.data.id;
    const group = await app.api("POST", "/groups", {
      token: owner.token,
      body: { businessId, name: "Notify Circle", groupType: "rotational_ajo", status: "active" },
    });
    groupId = group.data.id;
    const payerMembership = await app.api("POST", `/groups/${groupId}/members`, { token: owner.token, body: { userId: payer.id } });
    const debtorMembership = await app.api("POST", `/groups/${groupId}/members`, { token: owner.token, body: { userId: debtor.id } });
    debtorMembershipId = debtorMembership.data.id;

    // Started ten days ago, so the first due date has passed.
    const startDate = daysFromToday(-10);
    const plan = await app.api("POST", `/groups/${groupId}/contribution-plans`, {
      token: owner.token,
      body: { amountKobo: 500000, frequency: "monthly", startDate, dueDay: Number(startDate.slice(8, 10)) },
    });
    assert.equal(plan.status, 201);
    const dues = await app.api("GET", `/groups/${groupId}/dues`, { token: owner.token });
    const payerDue = dues.data.find((due: { member: { id: string } }) => due.member.id === payer.id);
    const paid = await app.api("POST", "/contributions", {
      token: owner.token,
      body: { groupId, memberId: payerMembership.data.id, dueId: payerDue.id, amountKobo: 500000, paymentMethod: "cash" },
      headers: { "idempotency-key": "notify-pay-1" },
    });
    assert.equal(paid.status, 201);
    const schedule = await app.api("POST", `/groups/${groupId}/payout-schedules`, {
      token: owner.token,
      body: { memberId: payer.id, payoutPosition: 1, scheduledDate: daysFromToday(2), expectedAmountKobo: 1000000 },
    });
    assert.equal(schedule.status, 201);
  });
  after(async () => {
    await app?.close();
  });

  it("shows the organizer their circle's events", async () => {
    const { items, unreadCount } = await feed(owner);
    // The payment the organizer recorded themselves isn't listed.
    assert.deepEqual(kinds(items), ["joined", "joined", "overdue-circle", "payout-soon"]);

    const overdue = items.find((item) => item.key.startsWith("overdue-circle:"))!;
    assert.equal(overdue.title, "1 member is overdue in Notify Circle");
    assert.match(overdue.message, /^Debtor hasn't paid in full/);
    assert.equal(overdue.href, `/members/directory?groupId=${groupId}`);
    assert.ok(items.every((item) => item.unread));
    assert.equal(unreadCount, 4);
  });

  it("shows a member only their own payment and payout", async () => {
    const { items, unreadCount } = await feed(payer);
    assert.deepEqual(kinds(items), ["payment", "payout-soon"]);
    assert.equal(items.find((item) => item.key.startsWith("payment:"))!.title, "Your ₦5,000 payment was recorded");
    assert.match(items.find((item) => item.key.startsWith("payout-soon:"))!.title, /^Your ₦10,000 payout is due on /);
    assert.ok(items.every((item) => item.href === `/groups/membership?groupId=${groupId}`));
    assert.equal(unreadCount, 2);
  });

  it("tells a member who hasn't paid that they are overdue, and nothing about others", async () => {
    const { items } = await feed(debtor);
    assert.deepEqual(kinds(items), ["overdue"]);
    assert.equal(items[0]!.title, "Your ₦5,000 contribution is overdue");
    assert.ok(items.every((item) => !item.message.includes("Payer")));
  });

  it("shows nothing to someone outside the circle", async () => {
    assert.deepEqual(await feed(outsider), { items: [], unreadCount: 0 });
  });

  it("marks a notification read", async () => {
    const before = await feed(payer);
    const payment = before.items.find((item) => item.key.startsWith("payment:"))!;
    const marked = await app.api("POST", "/notifications/read", { token: payer.token, body: { keys: [payment.key] } });
    assert.equal(marked.status, 200);
    assert.equal(marked.data.unreadCount, 1);

    const after = await feed(payer);
    assert.equal(after.items.find((item) => item.key === payment.key)!.unread, false);
    const count = await app.api("GET", "/notifications/unread-count", { token: payer.token });
    assert.deepEqual(count.data, { unreadCount: 1 });
  });

  it("marks everything read, and counts what happens afterwards", async () => {
    const cleared = await app.api("POST", "/notifications/read-all", { token: owner.token });
    assert.equal(cleared.status, 200);
    assert.equal(cleared.data.unreadCount, 0);

    const newcomer = await registerUser(app, "Newcomer");
    await app.api("POST", `/groups/${groupId}/members`, { token: owner.token, body: { userId: newcomer.id } });
    const { items, unreadCount } = await feed(owner);
    assert.equal(unreadCount, 1);
    assert.equal(items.find((item) => item.unread)!.title, "Newcomer joined Notify Circle");
  });

  it("shows the owner payments recorded by their staff", async () => {
    const staff = await registerUser(app, "Staff");
    await app.api("POST", `/businesses/${businessId}/members`, { token: owner.token, body: { userId: staff.id, role: "staff" } });
    const paid = await app.api("POST", "/contributions", {
      token: staff.token,
      body: { groupId, memberId: debtorMembershipId, amountKobo: 100000, paymentMethod: "bank_transfer" },
      headers: { "idempotency-key": "notify-staff-1" },
    });
    assert.equal(paid.status, 201);

    const ownerFeed = await feed(owner);
    const payment = ownerFeed.items.find((item) => item.key === `payment:${paid.data.id}`);
    assert.equal(payment?.title, "₦1,000 received from Debtor");
    assert.equal(payment?.message, "Bank transfer payment to Notify Circle, recorded by Staff.");
    assert.equal(payment?.unread, true);
    // Staff recorded it, so it isn't in their own feed.
    assert.ok((await feed(staff)).items.every((item) => item.key !== payment?.key));
  });

  it("rejects keys that aren't notification keys, and anonymous requests", async () => {
    const bad = await app.api("POST", "/notifications/read", { token: payer.token, body: { keys: ["<script>"] } });
    assert.equal(bad.status, 400);
    const anonymous = await app.api("GET", "/notifications");
    assert.equal(anonymous.status, 401);
  });
});
