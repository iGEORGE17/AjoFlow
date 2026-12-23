import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { registerUser, startTestApp, type TestApp, type TestUser } from "./harness.js";
import { todayInLagos } from "../../src/contributions/next-due-date.js";

// One savings group's lifecycle: setup, dues, contributions, reversal, payouts.
// Steps share state and run in order.
describe("savings group lifecycle", () => {
  let app: TestApp;
  let owner: TestUser; // owns the business
  let member: TestUser; // group member, not a business member
  let viewer: TestUser; // business viewer
  let outsider: TestUser; // no relationship
  let businessId: string;
  let groupId: string;
  let memberMembershipId: string;
  let dueId: string;
  let secondContributionId: string;

  const contribute = (body: Record<string, unknown>, key?: string) =>
    app.api("POST", "/contributions", {
      token: owner.token,
      body: { groupId, memberId: memberMembershipId, paymentMethod: "cash", ...body },
      headers: key ? { "idempotency-key": key } : {},
    });
  const dueStatus = async () => {
    const dues = await app.api("GET", `/groups/${groupId}/dues`, { token: owner.token });
    return dues.data.find((due: { id: string }) => due.id === dueId).status;
  };

  before(async () => {
    app = await startTestApp();
    [owner, member, viewer, outsider] = await Promise.all([
      registerUser(app, "Owner"),
      registerUser(app, "Member"),
      registerUser(app, "Viewer"),
      registerUser(app, "Outsider"),
    ]);
  });
  after(async () => {
    await app?.close();
  });

  describe("businesses", () => {
    it("creates a business with the creator as owner", async () => {
      const created = await app.api("POST", "/businesses", {
        token: owner.token,
        body: { name: "Market Savings", email: "Info@Market.NG" },
      });
      assert.equal(created.status, 201);
      assert.equal(created.data.owner.id, owner.id);
      assert.equal(created.data.email, "info@market.ng");
      assert.match(created.data.slug, /^market-savings-[0-9a-f]{8}$/);
      businessId = created.data.id;

      const list = await app.api("GET", "/businesses", { token: owner.token });
      assert.deepEqual(
        list.data.map((business: { id: string; membershipRole: string }) => [business.id, business.membershipRole]),
        [[businessId, "owner"]],
      );
    });

    it("hides the business from non-members", async () => {
      const response = await app.api("GET", `/businesses/${businessId}`, { token: outsider.token });
      assert.equal(response.status, 403);
      assert.equal(response.error?.code, "BUSINESS_ACCESS_DENIED");
    });

    it("invites a viewer, idempotently", async () => {
      const invite = () =>
        app.api("POST", `/businesses/${businessId}/members`, {
          token: owner.token,
          body: { userId: viewer.id, role: "viewer" },
        });
      const first = await invite();
      assert.equal(first.status, 201);
      assert.equal(first.data.role, "viewer");
      const second = await invite();
      assert.equal(second.data.id, first.data.id);

      const members = await app.api("GET", `/businesses/${businessId}/members`, { token: owner.token });
      assert.equal(members.data.length, 2);
    });

    it("does not let a viewer invite members", async () => {
      const response = await app.api("POST", `/businesses/${businessId}/members`, {
        token: viewer.token,
        body: { userId: outsider.id, role: "staff" },
      });
      assert.equal(response.status, 403);
      assert.equal(response.error?.code, "INSUFFICIENT_PERMISSION");
    });
  });

  describe("groups", () => {
    it("creates a group and rejects creation by a viewer", async () => {
      const created = await app.api("POST", "/groups", {
        token: owner.token,
        body: { businessId, name: "Weekly Ajo", groupType: "rotational_ajo", startDate: "2026-01-01" },
      });
      assert.equal(created.status, 201);
      assert.equal(created.data.status, "draft");
      assert.equal(created.data.business.id, businessId);
      assert.equal(created.data.createdBy.id, owner.id);
      groupId = created.data.id;

      const denied = await app.api("POST", "/groups", {
        token: viewer.token,
        body: { businessId, name: "Nope", groupType: "cooperative" },
      });
      assert.equal(denied.status, 403);
    });

    it("adds a member and rejects adding them twice", async () => {
      const added = await app.api("POST", `/groups/${groupId}/members`, {
        token: owner.token,
        body: { userId: member.id },
      });
      assert.equal(added.status, 201);
      assert.equal(added.data.role, "member");
      memberMembershipId = added.data.id;

      const again = await app.api("POST", `/groups/${groupId}/members`, {
        token: owner.token,
        body: { userId: member.id },
      });
      assert.equal(again.status, 409);
      assert.equal(again.error?.code, "MEMBER_EXISTS");
    });

    it("gives group members access to the group but not outsiders", async () => {
      const asMember = await app.api("GET", `/groups/${groupId}`, { token: member.token });
      assert.equal(asMember.status, 200);
      const memberGroups = await app.api("GET", "/groups", { token: member.token });
      assert.deepEqual(memberGroups.data.map((group: { id: string }) => group.id), [groupId]);

      const asOutsider = await app.api("GET", `/groups/${groupId}`, { token: outsider.token });
      assert.equal(asOutsider.status, 403);
      assert.equal(asOutsider.error?.code, "GROUP_ACCESS_DENIED");
    });

    it("updates a group", async () => {
      const updated = await app.api("PATCH", `/groups/${groupId}`, {
        token: owner.token,
        body: { status: "active", name: " Weekly Ajo 2026 " },
      });
      assert.equal(updated.status, 200);
      assert.equal(updated.data.status, "active");
      assert.equal(updated.data.name, "Weekly Ajo 2026");
    });
  });

  describe("contributions", () => {
    it("creates a plan with a due for each active member", async () => {
      const plan = await app.api("POST", `/groups/${groupId}/contribution-plans`, {
        token: owner.token,
        // A one-off contribution due today: exactly one due, already due.
        body: { amountKobo: 500000, frequency: "custom", startDate: todayInLagos(), dueDay: 1 },
      });
      assert.equal(plan.status, 201);
      assert.equal(plan.data.amountKobo, "500000");

      const dues = await app.api("GET", `/groups/${groupId}/dues`, { token: owner.token });
      assert.equal(dues.data.length, 1);
      assert.equal(dues.data[0].member.id, member.id);
      assert.equal(dues.data[0].dueDate, todayInLagos());
      assert.equal(dues.data[0].expectedAmountKobo, "500000");
      assert.equal(dues.data[0].status, "pending");
      dueId = dues.data[0].id;
    });

    it("requires an idempotency key", async () => {
      const response = await contribute({ dueId, amountKobo: 1000 });
      assert.equal(response.status, 400);
      assert.equal(response.error?.code, "IDEMPOTENCY_KEY_REQUIRED");
    });

    it("records a partial payment and replays it by idempotency key", async () => {
      const first = await contribute({ dueId, amountKobo: 200000, reference: " REF-1 " }, "pay-1");
      assert.equal(first.status, 201);
      assert.equal(first.data.amountKobo, "200000");
      assert.equal(first.data.reference, "REF-1");
      assert.equal(await dueStatus(), "partially_paid");

      const replay = await contribute({ dueId, amountKobo: 200000 }, "pay-1");
      assert.equal(replay.data.id, first.data.id);
      const records = await app.sql.query("SELECT count(*)::int AS n FROM contribution_records");
      assert.equal(records.rows[0].n, 1);
    });

    it("rejects paying more than is outstanding", async () => {
      const response = await contribute({ dueId, amountKobo: 300001 }, "pay-over");
      assert.equal(response.status, 400);
      assert.equal(response.error?.code, "CONTRIBUTION_OVERPAYMENT");
    });

    it("marks the due paid once fully paid", async () => {
      const second = await contribute({ dueId, amountKobo: 300000 }, "pay-2");
      assert.equal(second.status, 201);
      secondContributionId = second.data.id;
      assert.equal(await dueStatus(), "paid");
    });

    it("shows group members only their own contributions", async () => {
      const asMember = await app.api("GET", `/contributions?groupId=${groupId}`, { token: member.token });
      assert.equal(asMember.data.length, 2);
      assert.ok(asMember.data.every((record: { member: { id: string } }) => record.member.id === member.id));

      const others = await app.api("GET", `/contributions?groupId=${groupId}&memberId=${owner.id}`, {
        token: member.token,
      });
      assert.equal(others.status, 403);
      assert.equal(others.error?.code, "CONTRIBUTION_ACCESS_DENIED");
    });

    it("reverses a contribution once, even under concurrent requests", async () => {
      const attempts = await Promise.all(
        Array.from({ length: 4 }, () =>
          app.api("POST", `/contributions/${secondContributionId}/reverse`, {
            token: owner.token,
            body: { reason: "duplicate" },
          }),
        ),
      );
      assert.ok(attempts.every((attempt) => attempt.status === 201 && attempt.data.status === "reversed"));

      const ledger = await app.sql.query(
        `SELECT count(*)::int AS n FROM ledger_entries WHERE "eventType" = 'reversal' AND "referenceId" = $1`,
        [secondContributionId],
      );
      assert.equal(ledger.rows[0].n, 1);
      assert.equal(await dueStatus(), "partially_paid");
    });

    it("does not let a viewer reverse contributions", async () => {
      const response = await app.api("POST", `/contributions/${secondContributionId}/reverse`, {
        token: viewer.token,
        body: {},
      });
      assert.equal(response.status, 403);
    });

    it("summarizes expected, recorded, and outstanding amounts", async () => {
      const summary = await app.api("GET", `/groups/${groupId}/summary`, { token: owner.token });
      assert.equal(summary.data.activeMembers, 1);
      assert.equal(summary.data.expectedContributionsKobo, "500000");
      assert.equal(summary.data.recordedContributionsKobo, "200000");
      assert.equal(summary.data.outstandingKobo, "300000");
    });
  });

  describe("payouts", () => {
    let scheduleId: string;

    it("schedules a payout by group membership id or user id", async () => {
      const byMembership = await app.api("POST", `/groups/${groupId}/payout-schedules`, {
        token: owner.token,
        body: { memberId: memberMembershipId, payoutPosition: 1, scheduledDate: "2026-02-01", expectedAmountKobo: 900000 },
      });
      assert.equal(byMembership.status, 201);
      assert.equal(byMembership.data.member.id, member.id);
      scheduleId = byMembership.data.id;

      const byUser = await app.api("POST", `/groups/${groupId}/payout-schedules`, {
        token: owner.token,
        body: { memberId: member.id, payoutPosition: 2, scheduledDate: "2026-03-01", expectedAmountKobo: 900000 },
      });
      assert.equal(byUser.status, 201);

      const notMember = await app.api("POST", `/groups/${groupId}/payout-schedules`, {
        token: owner.token,
        body: { memberId: outsider.id, payoutPosition: 3, scheduledDate: "2026-04-01", expectedAmountKobo: 900000 },
      });
      assert.equal(notMember.status, 404);
    });

    it("records a payout once per idempotency key and marks the schedule paid", async () => {
      const record = () =>
        app.api("POST", `/payout-schedules/${scheduleId}/record`, {
          token: owner.token,
          body: { amountKobo: 900000, paymentDate: "2026-02-01", paymentMethod: "bank_transfer" },
          headers: { "idempotency-key": "payout-1" },
        });
      const first = await record();
      assert.equal(first.status, 201);
      const replay = await record();
      assert.equal(replay.data.id, first.data.id);

      const schedules = await app.api("GET", `/groups/${groupId}/payout-schedules`, { token: owner.token });
      assert.deepEqual(
        schedules.data.map((schedule: { payoutPosition: number; status: string }) => [schedule.payoutPosition, schedule.status]),
        [[1, "paid"], [2, "scheduled"]],
      );
    });

    it("refuses to pay out the same slot twice, even at the same moment", async () => {
      const again = (key: string) =>
        app.api("POST", `/payout-schedules/${scheduleId}/record`, {
          token: owner.token,
          body: { amountKobo: 900000, paymentDate: "2026-02-02", paymentMethod: "cash" },
          headers: { "idempotency-key": key },
        });
      const responses = await Promise.all([again("payout-2"), again("payout-3")]);
      assert.deepEqual(responses.map((response) => response.status), [409, 409]);
      assert.equal(responses[0]!.error?.code, "PAYOUT_ALREADY_RECORDED");

      const schedules = await app.api("GET", `/groups/${groupId}/payout-schedules`, { token: owner.token });
      const second = schedules.data.find((schedule: { payoutPosition: number }) => schedule.payoutPosition === 2);
      const both = await Promise.all(["race-a", "race-b"].map((key) =>
        app.api("POST", `/payout-schedules/${second.id}/record`, {
          token: owner.token,
          body: { amountKobo: 900000, paymentDate: "2026-03-01", paymentMethod: "cash" },
          headers: { "idempotency-key": key },
        }),
      ));
      assert.deepEqual(both.map((response) => response.status).sort(), [201, 409]);
    });

    it("lists payout records and summarizes payouts", async () => {
      const records = await app.api("GET", `/payout-records?groupId=${groupId}`, { token: member.token });
      assert.equal(records.data.length, 2);
      assert.ok(records.data.every((record: { schedule: { member: { id: string } } }) => record.schedule.member.id === member.id));

      const summary = await app.api("GET", `/groups/${groupId}/payout-summary`, { token: owner.token });
      assert.equal(summary.data.scheduledPayouts, 2);
      assert.equal(summary.data.paidPayoutRecords, 2);
    });
  });

  describe("membership changes", () => {
    it("removes a member, who then loses access", async () => {
      const removed = await app.api("DELETE", `/groups/${groupId}/members/${memberMembershipId}`, {
        token: owner.token,
      });
      assert.equal(removed.status, 200);
      assert.equal(removed.data.status, "removed");
      const access = await app.api("GET", `/groups/${groupId}`, { token: member.token });
      assert.equal(access.status, 403);
    });

    it("archives a group", async () => {
      const archived = await app.api("POST", `/groups/${groupId}/archive`, { token: owner.token });
      assert.equal(archived.status, 201);
      assert.equal(archived.data.status, "archived");
    });
  });
});
