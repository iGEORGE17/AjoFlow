import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { addDays, todayInLagos } from "../../src/contributions/next-due-date.js";
import { registerUser, startTestApp, type TestApp, type TestUser } from "./harness.js";

interface Due {
  id: string;
  member: { id: string };
  dueDate: string;
  expectedAmountKobo: string;
  status: string;
}

// Editing a circle, pausing and reopening it, removing members, and changing
// its plan: what members owe must follow each change.
describe("group management", () => {
  let app: TestApp;
  let owner: TestUser;
  let staff: TestUser;
  let stays: TestUser; // stays in the circle throughout
  let leaves: TestUser; // removed partway
  let groupId: string;
  let planId: string;
  let leavesMembershipId: string;

  const today = todayInLagos();
  const startDate = (() => {
    const date = new Date(`${today.slice(0, 7)}-01T00:00:00Z`);
    date.setUTCMonth(date.getUTCMonth() - 2);
    return date.toISOString().slice(0, 10);
  })();

  // The circle's two lasting members (a third joins and leaves briefly).
  const dues = async () => {
    const response = await app.api<Due[]>("GET", `/groups/${groupId}/dues`, { token: owner.token });
    assert.equal(response.status, 200);
    return response.data.filter((due) => due.member.id === stays.id || due.member.id === leaves.id);
  };
  const patchGroup = (token: string, body: unknown) => app.api("PATCH", `/groups/${groupId}`, { token, body });

  before(async () => {
    app = await startTestApp();
    [owner, staff, stays, leaves] = await Promise.all([
      registerUser(app, "Owner"),
      registerUser(app, "Staff"),
      registerUser(app, "Stays"),
      registerUser(app, "Leaves"),
    ]);
    const business = await app.api("POST", "/businesses", { token: owner.token, body: { name: "Manage Co" } });
    await app.api("POST", `/businesses/${business.data.id}/members`, { token: owner.token, body: { userId: staff.id, role: "staff" } });
    const group = await app.api("POST", "/groups", {
      token: owner.token,
      body: { businessId: business.data.id, name: "Managed Circle", groupType: "rotational_ajo", status: "active", maxMembers: 5 },
    });
    groupId = group.data.id;
    await app.api("POST", `/groups/${groupId}/members`, { token: owner.token, body: { userId: stays.id } });
    const leaving = await app.api("POST", `/groups/${groupId}/members`, { token: owner.token, body: { userId: leaves.id } });
    leavesMembershipId = leaving.data.id;
    const plan = await app.api("POST", `/groups/${groupId}/contribution-plans`, {
      token: owner.token,
      body: { amountKobo: 100000, frequency: "monthly", startDate, dueDay: 5, gracePeriodDays: 2 },
    });
    planId = plan.data.id;
    await app.api("POST", `/groups/${groupId}/payout-schedules`, {
      token: owner.token,
      body: { memberId: leaves.id, payoutPosition: 1, scheduledDate: addDays(today, 20), expectedAmountKobo: 200000 },
    });
  });
  after(async () => {
    await app?.close();
  });

  it("edits the circle's details, member limit and payment method", async () => {
    const updated = await patchGroup(staff.token, { name: " Managed Circle 2 ", description: "  ", maxMembers: 8, paymentMethod: "cash" });
    assert.equal(updated.status, 200);
    assert.equal(updated.data.name, "Managed Circle 2");
    assert.equal(updated.data.description, null);
    assert.equal(updated.data.maxMembers, 8);
    assert.equal(updated.data.paymentMethod, "cash");
  });

  it("won't lower the member limit below the members already in", async () => {
    const third = await registerUser(app, "Third");
    const added = await app.api("POST", `/groups/${groupId}/members`, { token: owner.token, body: { userId: third.id } });
    const tooLow = await patchGroup(owner.token, { maxMembers: 2 });
    assert.equal(tooLow.status, 400);
    assert.equal(tooLow.error?.code, "MAX_MEMBERS_TOO_LOW");
    assert.equal((await patchGroup(owner.token, { maxMembers: 3 })).status, 200);
    await app.api("DELETE", `/groups/${groupId}/members/${added.data.id}`, { token: owner.token });
    await patchGroup(owner.token, { maxMembers: 8 });
  });

  it("rejects an end date before the start date", async () => {
    const response = await patchGroup(owner.token, { startDate: "2027-03-01", endDate: "2027-01-01" });
    assert.equal(response.status, 400);
    assert.equal(response.error?.code, "INVALID_DATES");
  });

  it("lets only owners and admins archive", async () => {
    const byStaff = await patchGroup(staff.token, { status: "archived" });
    assert.equal(byStaff.status, 403);
    const byStaffArchive = await app.api("POST", `/groups/${groupId}/archive`, { token: staff.token });
    assert.equal(byStaffArchive.status, 403);
  });

  it("lets go of dues not yet due while paused, keeping what is already owed", async () => {
    const before = await dues();
    const upcoming = before.filter((due) => due.dueDate > today);
    assert.ok(upcoming.length > 0, "the next due exists ahead of time");
    const owed = before.filter((due) => due.dueDate <= today);

    const paused = await patchGroup(owner.token, { status: "paused" });
    assert.equal(paused.status, 200);
    const after = await dues();
    for (const due of after) {
      assert.equal(due.status, due.dueDate > today ? "waived" : owed.find((item) => item.id === due.id)!.status, due.dueDate);
    }
  });

  it("waives the periods missed while paused when the circle reopens", async () => {
    // Pretend the latest period came round while the circle was paused.
    const latestPast = (await dues()).filter((due) => due.dueDate <= today).map((due) => due.dueDate).sort().at(-1)!;
    await app.sql.query(`DELETE FROM contribution_dues WHERE "groupId" = $1 AND "dueDate" = $2`, [groupId, latestPast]);

    const reopened = await patchGroup(owner.token, { status: "active" });
    assert.equal(reopened.status, 200);
    const after = await dues();
    assert.ok(after.filter((due) => due.dueDate === latestPast).every((due) => due.status === "waived"));
    assert.ok(after.filter((due) => due.dueDate > today).every((due) => due.status === "pending"), "upcoming dues are owed again");
  });

  it("ends a removed member's future dues and payout, but not what they owe", async () => {
    const removed = await app.api("DELETE", `/groups/${groupId}/members/${leavesMembershipId}`, { token: owner.token });
    assert.equal(removed.status, 200);
    assert.equal(removed.data.status, "removed");
    assert.ok(removed.data.cancelledDues >= 1);
    assert.equal(removed.data.cancelledPayouts, 1);

    const theirs = (await dues()).filter((due) => due.member.id === leaves.id);
    assert.ok(theirs.filter((due) => due.dueDate > today).every((due) => due.status === "cancelled"));
    assert.ok(theirs.filter((due) => due.dueDate <= today).some((due) => due.status === "overdue"), "past dues are still owed");
    const schedules = await app.api("GET", `/groups/${groupId}/payout-schedules`, { token: owner.token });
    assert.deepEqual(schedules.data.map((schedule: { status: string }) => schedule.status), ["cancelled"]);
  });

  it("applies a new amount to dues not yet due, and a new grace period to unpaid ones", async () => {
    const before = await dues();
    const response = await app.api("PATCH", `/contribution-plans/${planId}`, {
      token: staff.token,
      body: { amountKobo: 150000, gracePeriodDays: 60 },
    });
    assert.equal(response.status, 200);
    assert.equal(response.data.amountKobo, "150000");

    const after = await dues();
    for (const due of after.filter((item) => item.member.id === stays.id)) {
      const old = before.find((item) => item.id === due.id)!;
      assert.equal(due.expectedAmountKobo, due.dueDate > today && old.status === "pending" ? "150000" : old.expectedAmountKobo, due.dueDate);
      // Sixty days' grace puts the recent dues back inside it.
      if (old.status === "overdue" && addDays(due.dueDate, 60) >= today) assert.equal(due.status, "pending");
    }
  });

  it("archives for an owner", async () => {
    const archived = await app.api("POST", `/groups/${groupId}/archive`, { token: owner.token });
    assert.equal(archived.status, 201);
    assert.equal(archived.data.status, "archived");
  });
});
