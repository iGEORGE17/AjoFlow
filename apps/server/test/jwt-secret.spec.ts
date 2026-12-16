import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  DEVELOPMENT_JWT_SECRET,
  resolveJwtSecret,
} from "../src/auth/jwt-secret.js";

const envOf =
  (vars: Record<string, string>) =>
  (key: string): string | undefined =>
    vars[key];

const STRONG_SECRET = "x".repeat(48);

describe("resolveJwtSecret", () => {
  describe("local development", () => {
    it("falls back to the development secret when unset", () => {
      assert.equal(resolveJwtSecret(envOf({})), DEVELOPMENT_JWT_SECRET);
    });

    it("falls back when set to blank", () => {
      assert.equal(
        resolveJwtSecret(envOf({ JWT_SECRET: "  " })),
        DEVELOPMENT_JWT_SECRET,
      );
    });

    it("uses JWT_SECRET when set, even if short", () => {
      assert.equal(resolveJwtSecret(envOf({ JWT_SECRET: "dev" })), "dev");
    });
  });

  for (const [label, vars] of [
    ["NODE_ENV=production", { NODE_ENV: "production" }],
    ["VERCEL_ENV=production", { VERCEL_ENV: "production" }],
    ["VERCEL_ENV=preview", { VERCEL_ENV: "preview" }],
  ] as const) {
    describe(`deployed (${label})`, () => {
      it("throws when unset", () => {
        assert.throws(() => resolveJwtSecret(envOf(vars)), /JWT_SECRET is not set/);
      });

      it("throws when blank", () => {
        assert.throws(
          () => resolveJwtSecret(envOf({ ...vars, JWT_SECRET: "   " })),
          /JWT_SECRET is not set/,
        );
      });

      it("throws for the public development secret", () => {
        assert.throws(
          () => resolveJwtSecret(envOf({ ...vars, JWT_SECRET: DEVELOPMENT_JWT_SECRET })),
          /public development secret/,
        );
      });

      it("throws when shorter than 32 characters", () => {
        assert.throws(
          () => resolveJwtSecret(envOf({ ...vars, JWT_SECRET: "x".repeat(31) })),
          /too short \(31 characters/,
        );
      });

      it("returns a strong secret unchanged", () => {
        assert.equal(
          resolveJwtSecret(envOf({ ...vars, JWT_SECRET: STRONG_SECRET })),
          STRONG_SECRET,
        );
      });
    });
  }

  it("treats VERCEL_ENV=development as local", () => {
    assert.equal(
      resolveJwtSecret(envOf({ VERCEL_ENV: "development" })),
      DEVELOPMENT_JWT_SECRET,
    );
  });
});
