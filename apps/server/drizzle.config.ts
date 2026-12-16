import { defineConfig } from "drizzle-kit";

// drizzle-kit is used only to generate SQL migrations from src/database/schema.ts
// (`pnpm db:generate`) and to check the migration folder (`pnpm db:check`).
// Neither needs a database connection. Migrations are applied by
// src/database/migrate.ts (`pnpm db:migrate`).
export default defineConfig({
  dialect: "postgresql",
  schema: "./src/database/schema.ts",
  out: "./drizzle",
  strict: true,
  verbose: true,
});
