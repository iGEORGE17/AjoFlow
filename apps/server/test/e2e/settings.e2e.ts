import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { registerUser, startTestApp, type TestApp, type TestUser } from "./harness.js";

// The Settings page: profile, password and sessions, business profile and
// staff, notification preferences, and deactivating an account.
describe("settings", () => {
  let app: TestApp;
  let owner: TestUser;
  let member: TestUser;
  let other: TestUser;
  let businessId: string;
  let groupId: string;

  const login = async (identifier: string, password: string, userAgent = "Settings test browser") =>
    app.api("POST", "/auth/login", { body: { identifier, password }, headers: { "user-agent": userAgent } });
  const emailOf = async (user: TestUser) => (await app.api("GET", "/auth/me", { token: user.token })).data.email as string;

  before(async () => {
    app = await startTestApp();
    [owner, member, other] = await Promise.all([
      registerUser(app, "Owner"),
      registerUser(app, "Member"),
      registerUser(app, "Other"),
    ]);
    const business = await app.api("POST", "/businesses", { token: owner.token, body: { name: "Settings Co" } });
    businessId = business.data.id;
    const group = await app.api("POST", "/groups", {
      token: owner.token,
      body: { businessId, name: "Settings Circle", groupType: "cooperative", status: "active" },
    });
    groupId = group.data.id;
    await app.api("POST", `/groups/${groupId}/members`, { token: owner.token, body: { userId: member.id } });
  });
  after(async () => {
    await app?.close();
  });

  describe("profile", () => {
    it("updates the name and phone", async () => {
      const response = await app.api("PATCH", "/auth/me", { token: member.token, body: { fullName: " Member Renamed ", phone: "+2348011112222" } });
      assert.equal(response.status, 200);
      assert.equal(response.data.fullName, "Member Renamed");
      assert.equal(response.data.phone, "+2348011112222");
    });

    it("refuses an email someone else uses, and removing every way to sign in", async () => {
      const taken = await app.api("PATCH", "/auth/me", { token: member.token, body: { email: await emailOf(other) } });
      assert.equal(taken.status, 409);
      const none = await app.api("PATCH", "/auth/me", { token: member.token, body: { email: "", phone: "" } });
      assert.equal(none.status, 400);
      assert.equal(none.error?.code, "IDENTIFIER_REQUIRED");
    });
  });

  describe("password and sessions", () => {
    let email: string;
    let keep: { token: string; refreshToken: string };
    let dropped: { refreshToken: string };

    before(async () => {
      email = await emailOf(other);
      const first = await login(email, "password123", "Phone browser");
      const second = await login(email, "password123", "Laptop browser");
      keep = { token: first.data.accessToken, refreshToken: first.data.refreshToken };
      dropped = { refreshToken: second.data.refreshToken };
    });

    it("lists sessions with their browser and which one is current", async () => {
      const response = await app.api("POST", "/auth/sessions", { token: keep.token, body: { refreshToken: keep.refreshToken } });
      assert.equal(response.status, 200);
      const current = response.data.filter((session: { current: boolean }) => session.current);
      assert.equal(current.length, 1);
      assert.equal(current[0].userAgent, "Phone browser");
      assert.ok(response.data.some((session: { userAgent: string }) => session.userAgent === "Laptop browser"));
    });

    it("refuses a wrong current password", async () => {
      const response = await app.api("POST", "/auth/password", { token: keep.token, body: { currentPassword: "wrong-password", newPassword: "new-password-1" } });
      assert.equal(response.status, 400);
      assert.equal(response.error?.code, "WRONG_PASSWORD");
    });

    it("changes the password and signs out every other session", async () => {
      const response = await app.api("POST", "/auth/password", {
        token: keep.token,
        body: { currentPassword: "password123", newPassword: "new-password-1", refreshToken: keep.refreshToken },
      });
      assert.equal(response.status, 200);
      assert.ok(response.data.signedOutSessions >= 2, "the other login and the registration session");

      assert.equal((await app.api("POST", "/auth/refresh", { body: { refreshToken: dropped.refreshToken } })).status, 401);
      const kept = await app.api("POST", "/auth/refresh", { body: { refreshToken: keep.refreshToken } });
      assert.equal(kept.status, 201);
      keep = { token: kept.data.accessToken, refreshToken: kept.data.refreshToken };

      assert.equal((await login(email, "password123")).status, 401);
      assert.equal((await login(email, "new-password-1")).status, 201);
    });

    it("signs out other devices on request", async () => {
      const response = await app.api("POST", "/auth/sessions/sign-out-others", { token: keep.token, body: { refreshToken: keep.refreshToken } });
      assert.equal(response.status, 200);
      assert.equal(response.data.signedOutSessions, 1);
      const sessions = await app.api("POST", "/auth/sessions", { token: keep.token, body: { refreshToken: keep.refreshToken } });
      assert.equal(sessions.data.length, 1);
    });
  });

  describe("business profile", () => {
    it("saves the settlement account, which the circle's members can see", async () => {
      const response = await app.api("PATCH", `/businesses/${businessId}`, {
        token: owner.token,
        body: { name: "Settings Co Ltd", settlementBankName: "GTBank", settlementAccountNumber: "0123456789", settlementAccountName: "Settings Co Ltd" },
      });
      assert.equal(response.status, 200);
      const seenByMember = await app.api("GET", `/groups/${groupId}`, { token: member.token });
      assert.equal(seenByMember.data.business.settlementAccountNumber, "0123456789");
      assert.equal(seenByMember.data.business.settlementBankName, "GTBank");
    });

    it("validates the fields it used to accept unchecked", async () => {
      const badAccount = await app.api("PATCH", `/businesses/${businessId}`, { token: owner.token, body: { settlementAccountNumber: "12345" } });
      assert.equal(badAccount.status, 400);
      const badEmail = await app.api("PATCH", `/businesses/${businessId}`, { token: owner.token, body: { email: "not-an-email" } });
      assert.equal(badEmail.status, 400);
      const unknown = await app.api("PATCH", `/businesses/${businessId}`, { token: owner.token, body: { ownerId: member.id } });
      assert.equal(unknown.status, 400);
    });
  });

  describe("staff", () => {
    let staffMembershipId: string;

    it("adds staff by the email they sign in with", async () => {
      const response = await app.api("POST", `/businesses/${businessId}/staff`, { token: owner.token, body: { identifier: await emailOf(other), role: "staff" } });
      assert.equal(response.status, 201);
      assert.equal(response.data.role, "staff");
      staffMembershipId = response.data.id;
      const again = await app.api("POST", `/businesses/${businessId}/staff`, { token: owner.token, body: { identifier: await emailOf(other), role: "admin" } });
      assert.equal(again.status, 409);
      const unknown = await app.api("POST", `/businesses/${businessId}/staff`, { token: owner.token, body: { identifier: "nobody@example.com", role: "staff" } });
      assert.equal(unknown.status, 404);
    });

    it("changes a role and suspends access, but never the owner's", async () => {
      const promoted = await app.api("PATCH", `/businesses/${businessId}/members/${staffMembershipId}`, { token: owner.token, body: { role: "admin" } });
      assert.equal(promoted.data.role, "admin");
      const members = await app.api("GET", `/businesses/${businessId}/members`, { token: owner.token });
      const ownerMembership = members.data.find((item: { role: string }) => item.role === "owner");
      const lockedOwner = await app.api("PATCH", `/businesses/${businessId}/members/${ownerMembership.id}`, { token: owner.token, body: { role: "staff" } });
      assert.equal(lockedOwner.status, 403);
      const suspended = await app.api("PATCH", `/businesses/${businessId}/members/${staffMembershipId}`, { token: owner.token, body: { status: "suspended" } });
      assert.equal(suspended.data.status, "suspended");
    });

    it("lets only owners and admins manage staff", async () => {
      const response = await app.api("POST", `/businesses/${businessId}/staff`, { token: member.token, body: { identifier: await emailOf(other), role: "staff" } });
      assert.equal(response.status, 403);
    });
  });

  describe("notification preferences", () => {
    it("leaves muted categories out of the feed", async () => {
      const before = await app.api("GET", "/notifications", { token: owner.token });
      assert.ok(before.data.items.some((item: { key: string }) => item.key.startsWith("joined:")));

      const saved = await app.api("PUT", "/notifications/preferences", { token: owner.token, body: { muted: ["members"] } });
      assert.deepEqual(saved.data, { muted: ["members"] });
      const after = await app.api("GET", "/notifications", { token: owner.token });
      assert.ok(after.data.items.every((item: { key: string }) => !item.key.startsWith("joined:")));
      assert.deepEqual((await app.api("GET", "/notifications/preferences", { token: owner.token })).data, { muted: ["members"] });

      const invalid = await app.api("PUT", "/notifications/preferences", { token: owner.token, body: { muted: ["everything"] } });
      assert.equal(invalid.status, 400);
    });
  });

  describe("deactivation", () => {
    it("refuses while the person organizes running circles", async () => {
      const response = await app.api("POST", "/auth/deactivate", { token: owner.token, body: { password: "password123" } });
      assert.equal(response.status, 409);
      assert.equal(response.error?.code, "HAS_RUNNING_CIRCLES");
    });

    it("needs the password, then closes the account and every session", async () => {
      const wrong = await app.api("POST", "/auth/deactivate", { token: member.token, body: { password: "nope-nope" } });
      assert.equal(wrong.status, 400);
      const response = await app.api("POST", "/auth/deactivate", { token: member.token, body: { password: "password123" } });
      assert.equal(response.status, 200);
      assert.equal((await app.api("POST", "/auth/refresh", { body: { refreshToken: member.refreshToken } })).status, 401);
      const signIn = await login(await (async () => {
        const { rows } = await app.sql.query<{ email: string }>(`SELECT email FROM users WHERE id = $1`, [member.id]);
        return rows[0]!.email;
      })(), "password123");
      assert.equal(signIn.status, 401);
      assert.equal(signIn.error?.code, "ACCOUNT_INACTIVE");
    });
  });
});
