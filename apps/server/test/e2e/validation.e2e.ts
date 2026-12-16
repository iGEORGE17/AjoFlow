import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { registerUser, startTestApp, type TestApp, type TestUser } from "./harness.js";

// Malformed input must be rejected with a 400, never reach Postgres as a 500.
describe("input validation", () => {
  let app: TestApp;
  let user: TestUser;
  const BAD = "not-a-uuid";
  const someId = randomUUID();

  before(async () => {
    app = await startTestApp();
    user = await registerUser(app, "Validator");
  });
  after(async () => {
    await app?.close();
  });

  // Every route with an id in its path, with a valid body where one is needed,
  // so only the id can be at fault.
  const routes: Array<[method: string, path: string, body?: unknown, headers?: Record<string, string>]> = [
    ["GET", `/businesses/${BAD}`],
    ["PATCH", `/businesses/${BAD}`, { name: "Valid name" }],
    ["GET", `/businesses/${BAD}/members`],
    ["POST", `/businesses/${BAD}/members`, { userId: someId, role: "staff" }],
    ["GET", `/groups/${BAD}`],
    ["PATCH", `/groups/${BAD}`, {}],
    ["POST", `/groups/${BAD}/archive`],
    ["GET", `/groups/${BAD}/members`],
    ["POST", `/groups/${BAD}/members`, { userId: someId }],
    ["DELETE", `/groups/${BAD}/members/${someId}`],
    ["DELETE", `/groups/${someId}/members/${BAD}`],
    ["GET", `/groups/${BAD}/summary`],
    ["POST", `/groups/${BAD}/contribution-plans`, { amountKobo: 1000, frequency: "monthly", startDate: "2026-01-01", dueDay: 1 }],
    ["GET", `/groups/${BAD}/contribution-plans`],
    ["GET", `/groups/${BAD}/dues`],
    ["GET", `/contributions/${BAD}`],
    ["POST", `/contributions/${BAD}/reverse`, {}],
    ["GET", `/members/${BAD}/contributions`],
    ["POST", `/groups/${BAD}/payout-schedules`, { memberId: someId, payoutPosition: 1, scheduledDate: "2026-01-01", expectedAmountKobo: 1000 }],
    ["GET", `/groups/${BAD}/payout-schedules`],
    ["PATCH", `/payout-schedules/${BAD}`, {}],
    ["POST", `/payout-schedules/${BAD}/record`, { amountKobo: 1000, paymentDate: "2026-01-01", paymentMethod: "cash" }, { "idempotency-key": "k" }],
    ["GET", `/groups/${BAD}/payout-summary`],
  ];

  for (const [method, path, body, headers] of routes) {
    it(`rejects a malformed id: ${method} ${path}`, async () => {
      const response = await app.api(method, path, { token: user.token, body, headers });
      assert.equal(response.status, 400);
      assert.equal(response.error?.code, "INVALID_ID");
    });
  }

  for (const path of [
    `/groups?businessId=${BAD}`,
    `/contributions?groupId=${BAD}`,
    `/contributions?memberId=${BAD}`,
    `/payout-records?groupId=${BAD}`,
  ]) {
    it(`rejects a malformed id in the query: GET ${path}`, async () => {
      const response = await app.api("GET", path, { token: user.token });
      assert.equal(response.status, 400);
      assert.equal(response.error?.code, "INVALID_ID");
    });
  }

  it("treats an empty optional id in the query as absent", async () => {
    const response = await app.api("GET", "/contributions?groupId=", { token: user.token });
    assert.equal(response.status, 200);
    assert.deepEqual(response.data, []);
  });

  it("returns 404 for a well-formed id that doesn't exist", async () => {
    const response = await app.api("GET", `/groups/${someId}`, { token: user.token });
    assert.equal(response.status, 404);
    assert.equal(response.error?.code, "GROUP_NOT_FOUND");
  });

  for (const [label, path, body, headers] of [
    ["businessId when creating a group", "/groups", { businessId: BAD, name: "Group", groupType: "cooperative" }],
    ["userId when inviting to a business", `/businesses/${someId}/members`, { userId: BAD, role: "staff" }],
    ["userId when adding a group member", `/groups/${someId}/members`, { userId: BAD }],
    ["memberId when scheduling a payout", `/groups/${someId}/payout-schedules`, { memberId: BAD, payoutPosition: 1, scheduledDate: "2026-01-01", expectedAmountKobo: 1000 }],
    ["ids when recording a contribution", "/contributions", { groupId: BAD, memberId: BAD, dueId: BAD, amountKobo: 1000, paymentMethod: "cash" }, { "idempotency-key": "k" }],
    ["recordedAt when recording a contribution", "/contributions", { groupId: someId, memberId: someId, amountKobo: 1000, paymentMethod: "cash", recordedAt: "yesterday" }, { "idempotency-key": "k" }],
  ] as const) {
    it(`rejects a malformed ${label}`, async () => {
      const response = await app.api("POST", path, { token: user.token, body, headers });
      assert.equal(response.status, 400);
      assert.equal(response.error?.code, "VALIDATION_ERROR");
    });
  }

  it("reports database rejections of bad values as 400, not 500", async () => {
    // Well-formed enough for the validator, but Postgres rejects February 30.
    const business = await app.api("POST", "/businesses", { token: user.token, body: { name: "Date Checks" } });
    const response = await app.api("POST", "/groups", {
      token: user.token,
      body: { businessId: business.data.id, name: "Leap Group", groupType: "cooperative", startDate: "2026-02-30" },
    });
    assert.equal(response.status, 400);
    assert.equal(response.error?.code, "VALIDATION_ERROR");
    assert.doesNotMatch(JSON.stringify(response), /Failed query|insert into/i);
  });
});
