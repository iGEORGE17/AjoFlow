import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { registerUser, startTestApp, type TestApp } from "./harness.js";

describe("auth", () => {
  let app: TestApp;
  before(async () => {
    app = await startTestApp();
  });
  after(async () => {
    await app?.close();
  });

  it("registers a user and returns a session", async () => {
    const response = await app.api("POST", "/auth/register", {
      body: { fullName: "  Ada Lovelace ", email: "ADA@Example.com", password: "password123" },
    });
    assert.equal(response.status, 201);
    assert.equal(response.data.user.fullName, "Ada Lovelace");
    assert.equal(response.data.user.email, "ada@example.com");
    assert.equal(response.data.expiresIn, 900);
    assert.ok(response.data.accessToken);
    assert.ok(response.data.refreshToken);
  });

  it("rejects a duplicate email", async () => {
    const response = await app.api("POST", "/auth/register", {
      body: { fullName: "Copy", email: "ada@example.com", password: "password123" },
    });
    assert.equal(response.status, 409);
    assert.equal(response.error?.code, "USER_EXISTS");
  });

  it("requires an email or phone", async () => {
    const response = await app.api("POST", "/auth/register", {
      body: { fullName: "Nobody", password: "password123" },
    });
    assert.equal(response.status, 400);
    assert.equal(response.error?.code, "IDENTIFIER_REQUIRED");
  });

  it("logs in case-insensitively and rejects a wrong password", async () => {
    const ok = await app.api("POST", "/auth/login", {
      body: { identifier: "Ada@EXAMPLE.com", password: "password123" },
    });
    assert.equal(ok.status, 201);
    const wrong = await app.api("POST", "/auth/login", {
      body: { identifier: "ada@example.com", password: "not-the-password" },
    });
    assert.equal(wrong.status, 401);
    assert.equal(wrong.error?.code, "INVALID_CREDENTIALS");
  });

  it("returns the current user from /auth/me", async () => {
    const user = await registerUser(app, "Grace Hopper");
    const me = await app.api("GET", "/auth/me", { token: user.token });
    assert.equal(me.status, 200);
    assert.equal(me.data.id, user.id);
    assert.equal(me.data.status, "active");
    const anonymous = await app.api("GET", "/auth/me");
    assert.equal(anonymous.status, 401);
  });

  it("rotates refresh tokens and rejects reuse", async () => {
    const user = await registerUser(app, "Rotating User");
    const first = await app.api("POST", "/auth/refresh", { body: { refreshToken: user.refreshToken } });
    assert.equal(first.status, 201);
    assert.notEqual(first.data.refreshToken, user.refreshToken);
    const reused = await app.api("POST", "/auth/refresh", { body: { refreshToken: user.refreshToken } });
    assert.equal(reused.status, 401);
    assert.equal(reused.error?.code, "INVALID_REFRESH_TOKEN");
  });

  it("lets a refresh token be used only once under concurrent requests", async () => {
    const user = await registerUser(app, "Racing User");
    const attempts = await Promise.all(
      Array.from({ length: 5 }, () =>
        app.api("POST", "/auth/refresh", { body: { refreshToken: user.refreshToken } }),
      ),
    );
    const statuses = attempts.map((attempt) => attempt.status).sort();
    assert.deepEqual(statuses, [201, 401, 401, 401, 401]);
  });

  it("revokes the refresh token on logout", async () => {
    const user = await registerUser(app, "Leaving User");
    const logout = await app.api("POST", "/auth/logout", { body: { refreshToken: user.refreshToken } });
    assert.equal(logout.status, 201);
    assert.deepEqual(logout.data, { loggedOut: true });
    const refresh = await app.api("POST", "/auth/refresh", { body: { refreshToken: user.refreshToken } });
    assert.equal(refresh.status, 401);
  });
});
