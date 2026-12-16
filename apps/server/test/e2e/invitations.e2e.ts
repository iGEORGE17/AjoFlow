import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { registerUser, startTestApp, type TestApp, type TestUser } from "./harness.js";

// Group invitation codes: creating groups with codes, previewing an invitation,
// and joining a group by accepting one. Steps share state and run in order.
describe("group invitations", () => {
  let app: TestApp;
  let owner: TestUser; // owns the business and organizes the groups
  let joiner: TestUser; // joins the open group by invitation
  let friend: TestUser;
  let latecomer: TestUser;
  let businessId: string;
  let openGroupId: string;
  let openCode: string;
  let draftCode: string;
  let joinerMembershipId: string;

  const createGroup = (body: Record<string, unknown>) =>
    app.api("POST", "/groups", {
      token: owner.token,
      body: { businessId, groupType: "rotational_ajo", ...body },
    });
  const preview = (code: string, user: TestUser = joiner) =>
    app.api("GET", `/groups/invitations/${encodeURIComponent(code)}`, { token: user.token });
  const accept = (code: string, user: TestUser) =>
    app.api("POST", `/groups/invitations/${encodeURIComponent(code)}/accept`, { token: user.token });
  const duesFor = async (userId: string) => {
    const { rows } = await app.sql.query<{ planId: string; dueDate: string; expectedAmountKobo: string }>(
      `SELECT "planId", to_char("dueDate", 'YYYY-MM-DD') AS "dueDate", "expectedAmountKobo"::text AS "expectedAmountKobo"
       FROM contribution_dues WHERE "groupId" = $1 AND "memberId" = $2`,
      [openGroupId, userId],
    );
    return rows;
  };

  before(async () => {
    app = await startTestApp();
    [owner, joiner, friend, latecomer] = await Promise.all([
      registerUser(app, "Organizer"),
      registerUser(app, "Joiner"),
      registerUser(app, "Friend"),
      registerUser(app, "Latecomer"),
    ]);
    const business = await app.api("POST", "/businesses", { token: owner.token, body: { name: "Invite Co" } });
    businessId = business.data.id;
  });
  after(async () => {
    await app?.close();
  });

  describe("creating groups", () => {
    it("gives each group a random invite code and default limits", async () => {
      const created = await createGroup({ name: "Draft Circle" });
      assert.equal(created.status, 201);
      assert.match(created.data.inviteCode, /^AJF-[0-9A-F]{8}$/);
      assert.equal(created.data.maxMembers, 12);
      assert.equal(created.data.paymentMethod, "both");
      assert.equal(created.data.status, "draft");
      draftCode = created.data.inviteCode;
    });

    it("accepts a member limit and payment method", async () => {
      const created = await createGroup({
        name: "Open Circle",
        status: "active",
        maxMembers: 2,
        paymentMethod: "bank_transfer",
      });
      assert.equal(created.status, 201);
      assert.equal(created.data.maxMembers, 2);
      assert.equal(created.data.paymentMethod, "bank_transfer");
      assert.notEqual(created.data.inviteCode, draftCode);
      openGroupId = created.data.id;
      openCode = created.data.inviteCode;
    });

    it("rejects an out-of-range member limit or unknown payment method", async () => {
      for (const body of [{ maxMembers: 1 }, { maxMembers: 501 }, { maxMembers: 2.5 }, { paymentMethod: "card" }]) {
        const response = await createGroup({ name: "Bad Circle", ...body });
        assert.equal(response.status, 400, JSON.stringify(body));
        assert.equal(response.error?.code, "VALIDATION_ERROR", JSON.stringify(body));
      }
    });

    it("sets up a contribution plan on the open group", async () => {
      const plan = await app.api("POST", `/groups/${openGroupId}/contribution-plans`, {
        token: owner.token,
        body: { amountKobo: 500_000, frequency: "monthly", startDate: "2027-01-01", dueDay: 5 },
      });
      assert.equal(plan.status, 201);
    });
  });

  describe("previewing an invitation", () => {
    it("requires a signed-in user", async () => {
      const response = await app.api("GET", `/groups/invitations/${openCode}`);
      assert.equal(response.status, 401);
    });

    it("rejects an unknown code", async () => {
      const response = await preview("AJF-00000000");
      assert.equal(response.status, 404);
      assert.equal(response.error?.code, "INVITATION_NOT_FOUND");
    });

    // An exact match, so contact details or internal ids can't creep back in:
    // anyone holding the code can see this.
    it("shows an open group with only what the join screen needs", async () => {
      const response = await preview(openCode);
      assert.equal(response.status, 200);
      assert.deepEqual(response.data, {
        group: {
          id: openGroupId,
          name: "Open Circle",
          description: null,
          groupType: "rotational_ajo",
          inviteCode: openCode,
          startDate: null,
          maxMembers: 2,
          paymentMethod: "bank_transfer",
        },
        organizer: { fullName: "Organizer" },
        business: { name: "Invite Co" },
        activeMemberCount: 0,
        spotsRemaining: 2,
        contributionPlan: { amountKobo: "500000", frequency: "monthly", startDate: "2027-01-01", gracePeriodDays: 0 },
        nextDueDate: "2027-01-05",
        canJoin: true,
        joinBlockedReason: null,
      });
    });

    it("matches codes regardless of case and surrounding spaces", async () => {
      const response = await preview(`  ${openCode.toLowerCase()} `);
      assert.equal(response.status, 200);
      assert.equal(response.data.group.id, openGroupId);
    });

    it("shows a draft group as not open to join", async () => {
      const response = await preview(draftCode);
      assert.equal(response.status, 200);
      assert.equal(response.data.canJoin, false);
      assert.match(response.data.joinBlockedReason, /hasn’t opened/);
      assert.equal(response.data.contributionPlan, null);
      assert.equal(response.data.nextDueDate, null);
    });
  });

  describe("accepting an invitation", () => {
    it("refuses to join a group that isn't open", async () => {
      const response = await accept(draftCode, joiner);
      assert.equal(response.status, 409);
      assert.equal(response.error?.code, "GROUP_NOT_OPEN");
    });

    it("rejects an unknown code", async () => {
      const response = await accept("AJF-00000000", joiner);
      assert.equal(response.status, 404);
      assert.equal(response.error?.code, "INVITATION_NOT_FOUND");
    });

    it("joins the group as a member", async () => {
      const response = await accept(openCode.toLowerCase(), joiner);
      assert.equal(response.status, 201);
      assert.equal(response.data.alreadyMember, false);
      assert.equal(response.data.memberNumber, 1);
      assert.deepEqual(response.data.group, { id: openGroupId, name: "Open Circle", inviteCode: openCode });
      joinerMembershipId = response.data.membershipId;

      const memberships = await app.api("GET", "/groups/memberships", { token: joiner.token });
      assert.deepEqual(memberships.data, [{ groupId: openGroupId, role: "member" }]);
    });

    it("creates the new member's dues for the active plan", async () => {
      const dues = await duesFor(joiner.id);
      assert.equal(dues.length, 1);
      assert.equal(dues[0]!.dueDate, "2027-01-05");
      assert.equal(dues[0]!.expectedAmountKobo, "500000");
    });

    it("is idempotent for an existing member", async () => {
      const response = await accept(openCode, joiner);
      assert.equal(response.status, 201);
      assert.equal(response.data.alreadyMember, true);
      assert.equal(response.data.membershipId, joinerMembershipId);
      assert.equal(response.data.memberNumber, 1);
      assert.equal((await duesFor(joiner.id)).length, 1);
    });

    it("counts the new member in the preview", async () => {
      const response = await preview(openCode, friend);
      assert.equal(response.data.activeMemberCount, 1);
      assert.equal(response.data.spotsRemaining, 1);
      assert.equal(response.data.canJoin, true);
    });

    it("gives the last spot to only one of two simultaneous joiners", async () => {
      const responses = await Promise.all([accept(openCode, friend), accept(openCode, latecomer)]);
      const statuses = responses.map((response) => response.status).sort();
      assert.deepEqual(statuses, [201, 409]);
      const winner = responses.find((response) => response.status === 201)!;
      const loser = responses.find((response) => response.status === 409)!;
      assert.equal(winner.data.memberNumber, 2);
      assert.equal(loser.error?.code, "GROUP_FULL");

      const members = await app.api("GET", `/groups/${openGroupId}/members`, { token: owner.token });
      assert.equal(members.data.filter((member: { status: string }) => member.status === "active").length, 2);
    });

    it("shows a full group as not open to join", async () => {
      const response = await preview(openCode, latecomer);
      assert.equal(response.data.spotsRemaining, 0);
      assert.equal(response.data.canJoin, false);
      assert.match(response.data.joinBlockedReason, /member limit/);
    });

    it("lets a removed member rejoin once a spot frees up", async () => {
      const removed = await app.api("DELETE", `/groups/${openGroupId}/members/${joinerMembershipId}`, {
        token: owner.token,
      });
      assert.equal(removed.status, 200);

      const rejoined = await accept(openCode, joiner);
      assert.equal(rejoined.status, 201);
      assert.equal(rejoined.data.alreadyMember, false);
      assert.equal(rejoined.data.membershipId, joinerMembershipId);
      assert.equal((await duesFor(joiner.id)).length, 1, "rejoining doesn't duplicate dues");
    });
  });
});
