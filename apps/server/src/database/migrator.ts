import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Client, type ClientConfig } from "pg";

// Drizzle applies all pending migrations in one transaction but takes no lock.
// Two concurrent runs could both apply the same migration, so this holds a
// Postgres advisory lock for the whole run. Session-level locks need a stable
// connection: use a direct connection or Supabase's Session pooler (port
// 5432), not the Transaction pooler.

// Arbitrary constant shared by every migration run of this app.
const MIGRATION_LOCK_ID = 727_001;

/** Applies pending migrations and returns how many are applied in total. */
export async function runMigrations(
  connection: ClientConfig,
  migrationsFolder: string,
): Promise<number> {
  const client = new Client(connection);
  await client.connect();
  try {
    await client.query("SELECT pg_advisory_lock($1)", [MIGRATION_LOCK_ID]);
    try {
      await migrate(drizzle({ client }), { migrationsFolder });
    } finally {
      await client.query("SELECT pg_advisory_unlock($1)", [MIGRATION_LOCK_ID]);
    }
    const { rows } = await client.query<{ count: string }>(
      "SELECT count(*) FROM drizzle.__drizzle_migrations",
    );
    return Number(rows[0]?.count ?? 0);
  } finally {
    await client.end();
  }
}
