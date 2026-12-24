import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { registerUser, startTestApp, type TestApp, type TestUser } from "./harness.js";

// Set by name, as in harness.ts: these tests don't run through turbo.
const setEnv = (key: string, value: string): void => {
  process.env[key] = value;
};
const ADMIN_EMAIL = "support.team@example.com";

// Support requests: the person who asks sees their own; the support team
// (SUPPORT_ADMIN_EMAILS) sees everyone's, replies, and resolves.
describe("help and support", () => {
  let app: TestApp;
  let member: TestUser;
  let other: TestUser;
  let admin: { token: string };
  let ticketId: string;

  before(async () => {
    setEnv("SUPPORT_ADMIN_EMAILS", ` ${ADMIN_EMAIL.toUpperCase()} , someone@else.test`);
    setEnv("SUPPORT_EMAIL", "help@example.com");
    setEnv("SUPPORT_WHATSAPP", "");
    app = await startTestApp();
    [member, other] = await Promise.all([registerUser(app, "Member"), registerUser(app, "Other")]);
    const registered = await app.api("POST", "/auth/register", { body: { fullName: "Support Agent", email: ADMIN_EMAIL, password: "password123" } });
    admin = { token: registered.data.accessToken };
  });
  after(async () => {
    await app?.close();
  });

  it("shows only the contact channels that are set, and who is on the support team", async () => {
    const forMember = await app.api("GET", "/support/contact", { token: member.token });
    assert.deepEqual(forMember.data, { email: "help@example.com", whatsapp: null, isSupportTeam: false });
    const forAdmin = await app.api("GET", "/support/contact", { token: admin.token });
    assert.equal(forAdmin.data.isSupportTeam, true);
  });

  it("opens a request with its first message", async () => {
    const tooShort = await app.api("POST", "/support/tickets", { token: member.token, body: { topic: "payouts", message: "help" } });
    assert.equal(tooShort.status, 400);
    const badTopic = await app.api("POST", "/support/tickets", { token: member.token, body: { topic: "nonsense", message: "A long enough message" } });
    assert.equal(badTopic.status, 400);

    const created = await app.api("POST", "/support/tickets", {
      token: member.token,
      body: { topic: "payouts", message: "Payout date is wrong for position 3\nIt shows Jan 25 but we agreed on Jan 20." },
    });
    assert.equal(created.status, 201);
    assert.match(created.data.reference, /^SUP-[A-F0-9]{6}$/);
    assert.equal(created.data.subject, "Payout date is wrong for position 3");
    assert.equal(created.data.status, "open");
    assert.equal(created.data.messages.length, 1);
    ticketId = created.data.id;

    const mine = await app.api("GET", "/support/tickets", { token: member.token });
    assert.deepEqual(mine.data.map((ticket: { id: string }) => ticket.id), [ticketId]);
  });

  it("keeps requests private to the person who asked and the support team", async () => {
    assert.equal((await app.api("GET", `/support/tickets/${ticketId}`, { token: other.token })).status, 404);
    assert.equal((await app.api("POST", `/support/tickets/${ticketId}/messages`, { token: other.token, body: { body: "Sneaky reply" } })).status, 404);
    assert.deepEqual((await app.api("GET", "/support/tickets", { token: other.token })).data, []);
    assert.equal((await app.api("GET", "/support/inbox", { token: member.token })).status, 403);
  });

  it("lets the support team see and answer it, signed as AjoFlow Support", async () => {
    const inbox = await app.api("GET", "/support/inbox", { token: admin.token });
    assert.equal(inbox.status, 200);
    const listed = inbox.data.find((ticket: { id: string }) => ticket.id === ticketId);
    assert.equal(listed.requester, "Member");
    assert.equal(listed.topicLabel, "Payouts");

    const notified = await app.api("GET", "/notifications", { token: admin.token });
    assert.ok(notified.data.items.some((item: { title: string }) => item.title.startsWith("New support request SUP-")));

    const replied = await app.api("POST", `/support/tickets/${ticketId}/messages`, { token: admin.token, body: { body: "Thanks, we’ve asked your organizer to correct it." } });
    assert.equal(replied.status, 201);
    assert.equal(replied.data.status, "answered");
    assert.equal(replied.data.viewerIsSupport, true);

    const seen = await app.api("GET", `/support/tickets/${ticketId}`, { token: member.token });
    assert.equal(seen.data.messages.at(-1).authorName, "AjoFlow Support");
    const feed = await app.api("GET", "/notifications", { token: member.token });
    const reply = feed.data.items.find((item: { key: string }) => item.key.startsWith("support-reply:"));
    assert.ok(reply.title.startsWith("AjoFlow Support replied to SUP-"));
    assert.equal(reply.href, `/help/request?id=${ticketId}`);
    assert.equal(reply.unread, true);
  });

  it("reopens on the member's reply, and resolves", async () => {
    const replied = await app.api("POST", `/support/tickets/${ticketId}/messages`, { token: member.token, body: { body: "It still shows Jan 25." } });
    assert.equal(replied.data.status, "open");
    const adminFeed = await app.api("GET", "/notifications", { token: admin.token });
    assert.ok(adminFeed.data.items.some((item: { title: string }) => item.title === `Member replied on ${replied.data.reference}`));

    const resolved = await app.api("POST", `/support/tickets/${ticketId}/resolve`, { token: member.token });
    assert.equal(resolved.status, 200);
    assert.equal(resolved.data.status, "resolved");
    const openInbox = await app.api("GET", "/support/inbox?status=open", { token: admin.token });
    assert.ok(openInbox.data.every((ticket: { id: string }) => ticket.id !== ticketId));
  });

  it("limits new requests to ten a day per person", async () => {
    for (let count = 1; count < 10; count++) {
      const response = await app.api("POST", "/support/tickets", { token: member.token, body: { topic: "other", message: `Question number ${count} for support` } });
      assert.equal(response.status, 201);
    }
    const eleventh = await app.api("POST", "/support/tickets", { token: member.token, body: { topic: "other", message: "One question too many today" } });
    assert.equal(eleventh.status, 400);
    assert.equal(eleventh.error?.code, "TOO_MANY_REQUESTS");
  });
});
