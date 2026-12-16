import path from "node:path";
import { buildPoolConfig } from "./database.config.js";
import { runMigrations } from "./migrator.js";

// Applies pending SQL migrations from apps/server/drizzle. Run with
// `pnpm db:migrate`, which builds first and loads the .env files.

const MIGRATIONS_FOLDER = path.resolve(import.meta.dirname, "../../drizzle");

async function main(): Promise<void> {
  const { max: _max, ...connection } = buildPoolConfig((key) => process.env[key]);
  const applied = await runMigrations(connection, MIGRATIONS_FOLDER);
  console.log(`Migrations up to date (${applied} applied).`);
}

main().catch((error: unknown) => {
  console.error("Migration failed:", error);
  process.exitCode = 1;
});
