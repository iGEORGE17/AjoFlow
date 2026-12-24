import "reflect-metadata";
import assert from "node:assert/strict";
import path from "node:path";
import type { INestApplication } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { Client, type ClientConfig } from "pg";
import { configureApp } from "../../src/app.setup.js";
import { type Database, DRIZZLE } from "../../src/database/database.module.js";
import { runMigrations } from "../../src/database/migrator.js";

// End-to-end harness: creates a throwaway database, applies the real
// migrations, and boots the real Nest app against it on a random port.
//
// It connects only through DB_HOST/DB_PORT/DB_USERNAME/DB_PASSWORD (defaults
// match compose.yaml) and refuses non-local hosts, because it creates and
// drops databases. DATABASE_URL is never used, even if a .env file sets it.

// Compiled to dist-test/test/e2e; the migrations live in apps/server/drizzle.
const MIGRATIONS_FOLDER = path.resolve(import.meta.dirname, "../../../drizzle");
const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "::1"]);

// Looked up by name, like database.config.ts. These tests don't run through
// turbo, so the variables aren't declared in turbo.json.
const env = (key: string): string | undefined => process.env[key];
const setEnv = (key: string, value: string): void => {
  process.env[key] = value;
};

function adminConnection(): ClientConfig {
  const host = env("DB_HOST") || "localhost";
  if (!LOCAL_HOSTS.has(host)) {
    throw new Error(
      `End-to-end tests create and drop databases, so they only run against a local Postgres (DB_HOST is "${host}").`,
    );
  }
  return {
    host,
    port: Number(env("DB_PORT") || "5432"),
    user: env("DB_USERNAME") || "ajoflow",
    password: env("DB_PASSWORD") || "ajoflow_dev",
    database: env("DB_DATABASE") || "ajoflow",
  };
}

async function withAdmin(
  admin: ClientConfig,
  run: (client: Client) => Promise<void>,
): Promise<void> {
  const client = new Client(admin);
  try {
    await client.connect();
  } catch (error) {
    throw new Error(
      `Cannot reach Postgres for end-to-end tests. Start it with "docker compose up -d postgres". (${(error as Error).message})`,
      { cause: error },
    );
  }
  try {
    await run(client);
  } finally {
    await client.end();
  }
}

export interface ApiResponse<T = any> {
  status: number;
  data: T;
  error: { code?: string } | undefined;
}

export interface TestApp {
  /** Calls the API as the user holding `token` (or anonymously). */
  api: <T = any>(
    method: string,
    path: string,
    options?: { token?: string; body?: unknown; headers?: Record<string, string> },
  ) => Promise<ApiResponse<T>>;
  /** Direct connection to the test database, for checks the API can't show. */
  sql: Client;
  close: () => Promise<void>;
}

/** Fails if a response exposes a password hash, under any key or nesting. */
function assertNoPasswordHashes(text: string, method: string, path: string): void {
  assert.ok(
    !text.includes('"passwordHash"') && !/\$2[aby]\$\d{2}\$/.test(text),
    `${method} ${path} returned a password hash`,
  );
}

export async function startTestApp(): Promise<TestApp> {
  // Captured before DB_DATABASE is pointed at the test database below.
  const admin = adminConnection();
  const database = `ajoflow_e2e_${process.pid}_${Date.now()}`;
  await withAdmin(admin, async (client) => {
    await client.query(`CREATE DATABASE "${database}"`);
  });
  const connection = { ...admin, database };
  const dropDatabase = () =>
    withAdmin(admin, async (client) => {
      await client.query(`DROP DATABASE IF EXISTS "${database}" WITH (FORCE)`);
    });

  let app: INestApplication | undefined;
  let sql: Client | undefined;
  let baseUrl: string;
  try {
    await runMigrations(connection, MIGRATIONS_FOLDER);

    // Point the app at the test database. An empty DATABASE_URL overrides any
    // value from .env files (process variables win), so the app uses DB_*.
    setEnv("DB_DATABASE", database);
    setEnv("DATABASE_URL", "");
    const { AppModule } = await import("../../src/app.module.js");
    app = await NestFactory.create(AppModule, { logger: false, rawBody: true });
    configureApp(app);
    await app.listen(0, "127.0.0.1");

    const db = app.get<Database>(DRIZZLE);
    const { rows } = await db.$client.query<{ name: string }>("SELECT current_database() AS name");
    assert.equal(rows[0]?.name, database, "The app is not connected to the test database");

    sql = new Client(connection);
    await sql.connect();
    baseUrl = `${await app.getUrl()}/api/v1`;
  } catch (error) {
    // Don't leave a half-built test database behind.
    await sql?.end().catch(() => undefined);
    await app?.close().catch(() => undefined);
    await dropDatabase();
    throw error;
  }
  const started = { app, sql };

  return {
    async api(method, path, { token, body, headers } = {}) {
      const response = await fetch(`${baseUrl}${path}`, {
        method,
        headers: {
          "content-type": "application/json",
          ...(token ? { authorization: `Bearer ${token}` } : {}),
          ...headers,
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      const text = await response.text();
      assertNoPasswordHashes(text, method, path);
      const json = text ? JSON.parse(text) : {};
      return { status: response.status, data: json.data, error: json.error };
    },
    sql: started.sql,
    async close() {
      await started.sql.end();
      await started.app.close();
      await dropDatabase();
    },
  };
}

export interface TestUser {
  id: string;
  token: string;
  refreshToken: string;
}

let userCounter = 0;

/** Registers a user with a unique email and returns their id and tokens. */
export async function registerUser(app: TestApp, fullName: string): Promise<TestUser> {
  const email = `${fullName.toLowerCase().replace(/\W+/g, ".")}.${++userCounter}@example.com`;
  const response = await app.api("POST", "/auth/register", {
    body: { fullName, email, password: "password123" },
  });
  assert.equal(response.status, 201, `register ${fullName}`);
  return {
    id: response.data.user.id,
    token: response.data.accessToken,
    refreshToken: response.data.refreshToken,
  };
}
