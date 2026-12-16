import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { is } from "drizzle-orm";
import { getTableConfig, PgTable } from "drizzle-orm/pg-core";
import * as schema from "../src/database/schema.js";

const tables = (Object.values(schema) as unknown[]).filter((value): value is PgTable =>
  is(value, PgTable),
);

describe("database schema", () => {
  it("defines the expected tables", () => {
    assert.equal(tables.length, 13);
  });

  // Supabase exposes `public` tables through its Data API with the public
  // publishable key. RLS with no policies is what keeps that API out.
  for (const table of tables) {
    const { name, enableRLS } = getTableConfig(table);
    it(`enables row level security on ${name}`, () => {
      assert.equal(enableRLS, true, `Add .enableRLS() to the "${name}" table in schema.ts`);
    });
  }
});
