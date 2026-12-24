import assert from "node:assert/strict";
import { createHmac, randomUUID } from "node:crypto";
import { createServer, type Server } from "node:http";
import { after, before, describe, it } from "node:test";
import { registerUser, startTestApp, type TestApp, type TestUser } from "./harness.js";

// Plans and Paystack billing, against a stand-in for Paystack's API.
const SECRET = "sk_test_ajoflow_e2e";
// Set by name, as in harness.ts: these tests don't run through turbo.
const setEnv = (key: string, value: string): void => {
  process.env[key] = value;
};

interface FakeCharge { amount: number; currency: string; email: string; callbackUrl: string; status: string }

function startFakePaystack(charges: Map<string, FakeCharge>): Promise<{ server: Server; url: string }> {
  return new Promise((resolve) => {
    const server = createServer((request, response) => {
      let body = "";
      request.on("data", (chunk) => (body += chunk));
      request.on("end", () => {
        const send = (status: number, json: unknown) => {
          response.writeHead(status, { "content-type": "application/json" });
          response.end(JSON.stringify(json));
        };
        if (request.headers.authorization !== `Bearer ${SECRET}`) return send(401, { status: false });
        if (request.method === "POST" && request.url === "/transaction/initialize") {
          const input = JSON.parse(body) as { reference: string; amount: number; currency: string; email: string; callback_url: string };
          charges.set(input.reference, { amount: input.amount, currency: input.currency, email: input.email, callbackUrl: input.callback_url, status: "success" });
          return send(200, { status: true, data: { authorization_url: `https://checkout.paystack.test/${input.reference}`, reference: input.reference } });
        }
        const verify = /^\/transaction\/verify\/(.+)$/.exec(request.url ?? "");
        if (request.method === "GET" && verify) {
          const charge = charges.get(decodeURIComponent(verify[1]!));
          if (!charge) return send(404, { status: false });
          return send(200, { status: true, data: { status: charge.status, amount: charge.amount, currency: charge.currency, reference: verify[1] } });
        }
        send(404, { status: false });
      });
    });
    server.listen(0, "127.0.0.1", () => {
      const address = server.address() as { port: number };
      resolve({ server, url: `http://127.0.0.1:${address.port}` });
    });
  });
}

describe("plans and billing", () => {
  let app: TestApp;
  let paystack: Server;
  const charges = new Map<string, FakeCharge>();
  let owner: TestUser;
  let staff: TestUser;
  let joiner: TestUser;
  let businessId: string;
  let firstGroupId: string;

  const summary = async () => (await app.api("GET", `/billing/${businessId}`, { token: owner.token })).data;
  const createGroup = (name: string, status: string) =>
    app.api("POST", "/groups", { token: owner.token, body: { businessId, name, groupType: "cooperative", status, maxMembers: 50 } });
  const checkout = (plan: string, token = owner.token) =>
    app.api("POST", "/billing/checkout", { token, body: { businessId, plan, returnUrl: "http://localhost:3000/subscription" } });
  const webhook = (payload: unknown, secret = SECRET) => {
    const raw = JSON.stringify(payload);
    return app.api("POST", "/billing/paystack/webhook", {
      body: payload,
      headers: { "x-paystack-signature": createHmac("sha512", secret).update(raw).digest("hex") },
    });
  };

  before(async () => {
    const fake = await startFakePaystack(charges);
    paystack = fake.server;
    setEnv("PAYSTACK_SECRET_KEY", SECRET);
    setEnv("PAYSTACK_API_URL", fake.url);
    app = await startTestApp();
    [owner, staff, joiner] = await Promise.all([registerUser(app, "Owner"), registerUser(app, "Staff"), registerUser(app, "Joiner")]);
    const business = await app.api("POST", "/businesses", { token: owner.token, body: { name: "Billing Co" } });
    businessId = business.data.id;
    await app.api("POST", `/businesses/${businessId}/members`, { token: owner.token, body: { userId: staff.id, role: "staff" } });
  });
  after(async () => {
    await app?.close();
    paystack?.close();
  });

  it("starts on Starter with its limits and usage", async () => {
    const data = await summary();
    assert.equal(data.plan, "starter");
    assert.equal(data.planExpiresAt, null);
    assert.equal(data.billingEnabled, true);
    assert.deepEqual(data.plans.map((plan: { id: string; priceKobo: number }) => [plan.id, plan.priceKobo]), [["starter", 0], ["professional", 250000], ["business", 600000]]);
    assert.deepEqual(data.usage, { runningCircles: 0, largestCircleMembers: 0 });
  });

  it("allows one running circle on Starter; drafts don't count", async () => {
    const first = await createGroup("First", "active");
    assert.equal(first.status, 201);
    firstGroupId = first.data.id;
    const second = await createGroup("Second", "active");
    assert.equal(second.status, 403);
    assert.equal(second.error?.code, "PLAN_CIRCLE_LIMIT");
    const draft = await createGroup("Draft", "draft");
    assert.equal(draft.status, 201);
    const opened = await app.api("PATCH", `/groups/${draft.data.id}`, { token: owner.token, body: { status: "active" } });
    assert.equal(opened.status, 403);
  });

  it("caps a circle at 10 members on Starter, whatever its own limit", async () => {
    // Ten members, added straight to the database for speed.
    for (let index = 0; index < 10; index++) {
      const userId = randomUUID();
      await app.sql.query(`INSERT INTO users (id, "fullName", email, "passwordHash") VALUES ($1, $2, $3, 'x')`, [userId, `Member ${index}`, `cap-${index}-${userId}@example.com`]);
      await app.sql.query(`INSERT INTO group_members (id, "groupId", "userId", role, status) VALUES ($1, $2, $3, 'member', 'active')`, [randomUUID(), firstGroupId, userId]);
    }
    const added = await app.api("POST", `/groups/${firstGroupId}/members`, { token: owner.token, body: { userId: joiner.id } });
    assert.equal(added.status, 409);
    assert.equal(added.error?.code, "PLAN_MEMBER_LIMIT");
    const group = await app.api("GET", `/groups/${firstGroupId}`, { token: owner.token });
    const preview = await app.api("GET", `/groups/invitations/${group.data.inviteCode}`, { token: joiner.token });
    assert.equal(preview.data.spotsRemaining, 0);
    assert.equal(preview.data.canJoin, false);
    const joined = await app.api("POST", `/groups/invitations/${group.data.inviteCode}/accept`, { token: joiner.token, body: {} });
    assert.equal(joined.status, 409);
    assert.deepEqual((await summary()).usage, { runningCircles: 1, largestCircleMembers: 10 });
  });

  it("lets only owners and admins start a checkout", async () => {
    const response = await checkout("professional", staff.token);
    assert.equal(response.status, 403);
  });

  it("switches Professional on once Paystack confirms the payment", async () => {
    const started = await checkout("professional");
    assert.equal(started.status, 200);
    const reference = started.data.reference as string;
    assert.match(reference, /^AJF-SUB-[A-F0-9]{16}$/);
    assert.equal(started.data.authorizationUrl, `https://checkout.paystack.test/${reference}`);
    assert.equal(charges.get(reference)!.amount, 250000);
    assert.equal(charges.get(reference)!.callbackUrl, "http://localhost:3000/subscription");
    assert.equal((await summary()).plan, "starter", "nothing changes before payment");

    const verified = await app.api("POST", "/billing/verify", { token: owner.token, body: { reference } });
    assert.equal(verified.status, 200);
    assert.equal(verified.data.status, "paid");
    const data = await summary();
    assert.equal(data.plan, "professional");
    const days = (Date.parse(data.planExpiresAt) - Date.now()) / 86_400_000;
    assert.ok(days > 27 && days < 32, `about a month (${days} days)`);
    assert.equal(data.payments.length, 1);

    // Verifying again doesn't add another month.
    await app.api("POST", "/billing/verify", { token: owner.token, body: { reference } });
    assert.equal((await summary()).planExpiresAt, data.planExpiresAt);
  });

  it("lifts the limits on Professional", async () => {
    assert.equal((await createGroup("Second", "active")).status, 201);
    const added = await app.api("POST", `/groups/${firstGroupId}/members`, { token: owner.token, body: { userId: joiner.id } });
    assert.equal(added.status, 201);
  });

  it("renews through a signed webhook, adding a month after the current one", async () => {
    const before = Date.parse((await summary()).planExpiresAt);
    const started = await checkout("professional");
    const reference = started.data.reference as string;
    const payload = { event: "charge.success", data: { reference, status: "success", amount: 250000, currency: "NGN" } };

    const forged = await webhook(payload, "sk_wrong");
    assert.equal(forged.status, 401);
    assert.equal(Date.parse((await summary()).planExpiresAt), before);

    assert.equal((await webhook(payload)).status, 200);
    assert.equal((await webhook(payload)).status, 200, "Paystack retries are harmless");
    const after = Date.parse((await summary()).planExpiresAt);
    const added = (after - before) / 86_400_000;
    assert.ok(added > 27 && added < 32, `extended by about a month (${added} days)`);
  });

  it("marks a payment for the wrong amount failed without changing the plan", async () => {
    const before = (await summary()).planExpiresAt;
    const started = await checkout("business");
    const reference = started.data.reference as string;
    charges.get(reference)!.amount = 100;
    const verified = await app.api("POST", "/billing/verify", { token: owner.token, body: { reference } });
    assert.equal(verified.data.status, "failed");
    const data = await summary();
    assert.equal(data.plan, "professional");
    assert.equal(data.planExpiresAt, before);
  });

  it("starts a higher plan now, and won't sell a lower one while it runs", async () => {
    const started = await checkout("business");
    await app.api("POST", "/billing/verify", { token: owner.token, body: { reference: started.data.reference } });
    assert.equal((await summary()).plan, "business");
    const lower = await checkout("professional");
    assert.equal(lower.status, 409);
    assert.equal(lower.error?.code, "PLAN_DOWNGRADE_NOT_AVAILABLE");
  });

  it("falls back to Starter when the plan runs out, keeping existing circles", async () => {
    await app.sql.query(`UPDATE businesses SET "planExpiresAt" = now() - interval '1 day' WHERE id = $1`, [businessId]);
    const data = await summary();
    assert.equal(data.plan, "starter");
    assert.equal(data.lapsedPlan, "business");
    assert.equal(data.usage.runningCircles, 2, "both circles keep running");
    assert.equal((await createGroup("Third", "active")).status, 403);
  });
});
