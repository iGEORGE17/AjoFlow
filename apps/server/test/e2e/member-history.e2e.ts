import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { registerUser, startTestApp, type TestApp, type TestUser } from "./harness.js";

// GET /members/:id/contributions for a member who belongs to groups in two
// businesses. Each business may see only its own records. Regression test for
// a bug that returned every business's records to a member of any one of them.
describe("member contribution history across businesses", () => {
  let app: TestApp;
  let ownerOne: TestUser; // owns business one
  let ownerTwo: TestUser; // owns business two
  let member: TestUser; // in a group in each business
  let viewerOne: TestUser; // viewer in business one only
  let outsider: TestUser;

  async function businessWithContribution(owner: TestUser, name: string, amountKobo: number) {
    const business = await app.api("POST", "/businesses", { token: owner.token, body: { name } });
    const group = await app.api("POST", "/groups", {
      token: owner.token,
      body: { businessId: business.data.id, name: `${name} group`, groupType: "cooperative" },
    });
    const membership = await app.api("POST", `/groups/${group.data.id}/members`, {
      token: owner.token,
      body: { userId: member.id },
    });
    const contribution = await app.api("POST", "/contributions", {
      token: owner.token,
      body: { groupId: group.data.id, memberId: membership.data.id, amountKobo, paymentMethod: "cash" },
      headers: { "idempotency-key": `${name}-1` },
    });
    assert.equal(contribution.status, 201);
    return business.data.id as string;
  }

  const visibleAmounts = async (viewer: TestUser) => {
    const response = await app.api("GET", `/members/${member.id}/contributions`, { token: viewer.token });
    assert.equal(response.status, 200);
    return response.data.map((record: { amountKobo: string }) => record.amountKobo).sort();
  };

  before(async () => {
    app = await startTestApp();
    [ownerOne, ownerTwo, member, viewerOne, outsider] = await Promise.all([
      registerUser(app, "Owner One"),
      registerUser(app, "Owner Two"),
      registerUser(app, "Member"),
      registerUser(app, "Viewer One"),
      registerUser(app, "Outsider"),
    ]);
    // Business two's record is created first: the old code authorized against
    // the business of the member's first record.
    await businessWithContribution(ownerTwo, "Business Two", 2222);
    const businessOne = await businessWithContribution(ownerOne, "Business One", 1111);
    await app.api("POST", `/businesses/${businessOne}/members`, {
      token: ownerOne.token,
      body: { userId: viewerOne.id, role: "viewer" },
    });
  });
  after(async () => {
    await app?.close();
  });

  it("shows each business owner only their business's records", async () => {
    assert.deepEqual(await visibleAmounts(ownerOne), ["1111"]);
    assert.deepEqual(await visibleAmounts(ownerTwo), ["2222"]);
  });

  it("shows a business viewer only that business's records", async () => {
    assert.deepEqual(await visibleAmounts(viewerOne), ["1111"]);
  });

  it("shows nothing to an unrelated user", async () => {
    assert.deepEqual(await visibleAmounts(outsider), []);
  });

  it("shows members their full history", async () => {
    assert.deepEqual(await visibleAmounts(member), ["1111", "2222"]);
  });
});
