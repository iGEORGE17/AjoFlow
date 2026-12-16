import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { buildPoolConfig } from "../src/database/database.config.js";

const envOf =
  (vars: Record<string, string>) =>
  (key: string): string | undefined =>
    vars[key];

describe("buildPoolConfig", () => {
  it("uses the DB_* settings without SSL when DATABASE_URL is unset", () => {
    const config = buildPoolConfig(envOf({ DB_HOST: "db", DB_PORT: "6000" }));
    assert.equal(config.connectionString, undefined);
    assert.equal(config.host, "db");
    assert.equal(config.port, 6000);
    assert.equal(config.ssl, undefined);
  });

  it("uses DATABASE_URL with SSL and drops sslmode, which would override it", () => {
    const config = buildPoolConfig(
      envOf({ DATABASE_URL: "postgresql://u:p%40ss@host:6543/postgres?sslmode=require&pgbouncer=true" }),
    );
    assert.equal(config.connectionString, "postgresql://u:p%40ss@host:6543/postgres?pgbouncer=true");
    assert.deepEqual(config.ssl, { rejectUnauthorized: false });
  });

  it("accepts a value pasted with surrounding quotes", () => {
    for (const quoted of ['"postgresql://u:p@host:6543/db"', "'postgresql://u:p@host:6543/db'"]) {
      const config = buildPoolConfig(envOf({ DATABASE_URL: quoted }));
      assert.equal(config.connectionString, "postgresql://u:p@host:6543/db");
    }
  });

  it("rejects an invalid URL without revealing the password", () => {
    const password = "SuperSecret#1";
    let thrown: unknown;
    try {
      buildPoolConfig(envOf({ DATABASE_URL: `postgresql://u:${password}@host:6543/db` }));
    } catch (error) {
      thrown = error;
    }
    assert.ok(thrown instanceof Error);
    assert.match(thrown.message, /DATABASE_URL is not a valid connection URL/);
    // Nothing reachable from the error may contain the password.
    assert.doesNotMatch(JSON.stringify(thrown, Object.getOwnPropertyNames(thrown)), /SuperSecret/);
    assert.equal(thrown.cause, undefined);
  });
});
