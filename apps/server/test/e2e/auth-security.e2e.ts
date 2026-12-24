import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import { after, before, describe, it } from "node:test";
import { registerUser, startTestApp, type TestApp, type TestUser } from "./harness.js";

// Set by name, as in harness.ts: these tests don't run through turbo.
const setEnv = (key: string, value: string): void => {
  process.env[key] = value;
};

interface SentEmail { from: string; to: string[]; subject: string; text: string }

function startFakeResend(sent: SentEmail[]): Promise<{ server: Server; url: string }> {
  return new Promise((resolve) => {
    const server = createServer((request, response) => {
      let body = "";
      request.on("data", (chunk) => (body += chunk));
      request.on("end", () => {
        const ok = request.method === "POST" && request.url === "/emails" && request.headers.authorization === "Bearer re_test_key";
        if (ok) sent.push(JSON.parse(body) as SentEmail);
        response.writeHead(ok ? 200 : 401, { "content-type": "application/json" });
        response.end(JSON.stringify(ok ? { id: `email_${sent.length}` } : { error: "unauthorized" }));
      });
    });
    server.listen(0, "127.0.0.1", () => resolve({ server, url: `http://127.0.0.1:${(server.address() as { port: number }).port}` }));
  });
}

// Sign-in rate limiting and password reset by email.
describe("sign-in limits and password reset", () => {
  let app: TestApp;
  let resend: Server;
  const sent: SentEmail[] = [];
  let target: TestUser;
  let bystander: TestUser;
  let targetEmail: string;
  let bystanderEmail: string;

  const login = (identifier: string, password: string) => app.api("POST", "/auth/login", { body: { identifier, password } });
  const emailOf = async (user: TestUser) => (await app.api("GET", "/auth/me", { token: user.token })).data.email as string;
  const tokenFrom = (email: SentEmail) => /\/\?reset=([a-f0-9]{64})/.exec(email.text)?.[1];

  before(async () => {
    const fake = await startFakeResend(sent);
    resend = fake.server;
    setEnv("RESEND_API_KEY", "re_test_key");
    setEnv("RESEND_API_URL", fake.url);
    setEnv("EMAIL_FROM", "AjoFlow <no-reply@example.com>");
    setEnv("APP_URL", "https://app.example.com/ignored-path");
    app = await startTestApp();
    [target, bystander] = await Promise.all([registerUser(app, "Target"), registerUser(app, "Bystander")]);
    [targetEmail, bystanderEmail] = await Promise.all([emailOf(target), emailOf(bystander)]);
  });
  after(async () => {
    await app?.close();
    resend?.close();
  });

  describe("sign-in rate limiting", () => {
    it("pauses an account after five wrong passwords, even for the right one", async () => {
      for (let attempt = 1; attempt <= 5; attempt++) {
        assert.equal((await login(targetEmail, "wrong-password")).status, 401, `attempt ${attempt}`);
      }
      const locked = await login(targetEmail.toUpperCase(), "password123");
      assert.equal(locked.status, 429);
      assert.equal(locked.error?.code, "TOO_MANY_ATTEMPTS");
    });

    it("doesn't affect other accounts", async () => {
      assert.equal((await login(bystanderEmail, "password123")).status, 201);
    });

    it("lets the account sign in again once the window has passed", async () => {
      await app.sql.query(`UPDATE auth_attempts SET "createdAt" = now() - interval '16 minutes' WHERE subject = $1`, [targetEmail]);
      assert.equal((await login(targetEmail, "password123")).status, 201);
    });

    it("starts counting again after a successful sign-in", async () => {
      for (let attempt = 1; attempt <= 4; attempt++) await login(bystanderEmail, "wrong-password");
      assert.equal((await login(bystanderEmail, "password123")).status, 201);
      for (let attempt = 1; attempt <= 4; attempt++) {
        assert.equal((await login(bystanderEmail, "wrong-password")).status, 401);
      }
      assert.equal((await login(bystanderEmail, "password123")).status, 201);
    });

    it("limits wrong current passwords when changing it while signed in", async () => {
      for (let attempt = 1; attempt <= 5; attempt++) {
        await app.api("POST", "/auth/password", { token: bystander.token, body: { currentPassword: "nope-nope", newPassword: "another-pass-1" } });
      }
      const locked = await app.api("POST", "/auth/password", { token: bystander.token, body: { currentPassword: "password123", newPassword: "another-pass-1" } });
      assert.equal(locked.status, 429);
    });
  });

  describe("forgot password", () => {
    let token: string;

    it("says reset emails are available", async () => {
      const options = await app.api("GET", "/auth/password/reset-options");
      assert.equal(options.status, 200);
      assert.equal(options.data.emailEnabled, true);
    });

    it("answers the same for unknown accounts, without sending anything", async () => {
      const response = await app.api("POST", "/auth/password/forgot", { body: { identifier: "nobody-here@example.com" } });
      assert.equal(response.status, 200);
      assert.deepEqual(response.data, { requested: true });
      assert.equal(sent.length, 0);
    });

    it("emails a one-time link built from APP_URL", async () => {
      const response = await app.api("POST", "/auth/password/forgot", { body: { identifier: ` ${targetEmail.toUpperCase()} ` } });
      assert.deepEqual(response.data, { requested: true });
      assert.equal(sent.length, 1);
      assert.deepEqual(sent[0]!.to, [targetEmail]);
      assert.equal(sent[0]!.from, "AjoFlow <no-reply@example.com>");
      assert.match(sent[0]!.text, /https:\/\/app\.example\.com\/\?reset=[a-f0-9]{64}/);
      token = tokenFrom(sent[0]!)!;
      const { rows } = await app.sql.query(`SELECT "tokenHash" FROM password_resets`);
      assert.ok(rows.every((row: { tokenHash: string }) => row.tokenHash !== token), "only a hash is stored");
    });

    it("makes only the newest link work", async () => {
      await app.api("POST", "/auth/password/forgot", { body: { identifier: targetEmail } });
      const newest = tokenFrom(sent.at(-1)!)!;
      const old = await app.api("POST", "/auth/password/reset", { body: { token, newPassword: "fresh-pass-1" } });
      assert.equal(old.status, 400);
      assert.equal(old.error?.code, "INVALID_RESET_LINK");
      token = newest;
    });

    it("sets the new password once, and signs out every session", async () => {
      const reset = await app.api("POST", "/auth/password/reset", { body: { token, newPassword: "fresh-pass-1" } });
      assert.equal(reset.status, 200);
      assert.equal((await app.api("POST", "/auth/refresh", { body: { refreshToken: target.refreshToken } })).status, 401);
      assert.equal((await login(targetEmail, "password123")).status, 401);
      assert.equal((await login(targetEmail, "fresh-pass-1")).status, 201);
      const again = await app.api("POST", "/auth/password/reset", { body: { token, newPassword: "another-pass-2" } });
      assert.equal(again.status, 400);
    });

    it("refuses an expired link", async () => {
      await app.api("POST", "/auth/password/forgot", { body: { identifier: bystanderEmail } });
      const expiring = tokenFrom(sent.at(-1)!)!;
      await app.sql.query(`UPDATE password_resets SET "expiresAt" = now() - interval '1 minute' WHERE "usedAt" IS NULL`);
      const response = await app.api("POST", "/auth/password/reset", { body: { token: expiring, newPassword: "fresh-pass-1" } });
      assert.equal(response.status, 400);
    });

    it("limits reset emails to three an hour per account", async () => {
      // Target has asked twice already in this test file.
      await app.api("POST", "/auth/password/forgot", { body: { identifier: targetEmail } });
      const fourth = await app.api("POST", "/auth/password/forgot", { body: { identifier: targetEmail } });
      assert.equal(fourth.status, 429);
      const badToken = await app.api("POST", "/auth/password/reset", { body: { token: "not-a-token", newPassword: "fresh-pass-1" } });
      assert.equal(badToken.status, 400);
    });
  });
});
