import type { PoolConfig } from "pg";
import type { ConnectionOptions } from "node:tls";

/** Looks up an environment variable (ConfigService in Nest, process.env in scripts). */
export type EnvLookup = (key: string) => string | undefined;

// Query parameters that `pg` turns into its own `ssl` setting. Because `pg`
// lets values parsed from the connection string override explicit options,
// leaving these in would silently replace the SSL config built below.
const SSL_URL_PARAMS = [
  "sslmode",
  "ssl",
  "sslcert",
  "sslkey",
  "sslrootcert",
  "uselibpqcompat",
];

/**
 * Parses DATABASE_URL. Never lets the value reach an error: Node's
 * "Invalid URL" error carries the input, which includes the password, and
 * would end up in the logs.
 */
function parseDatabaseUrl(databaseUrl: string): URL {
  // Values pasted into dashboards often keep their quotes.
  const value = databaseUrl.trim().replace(/^(["'])(.*)\1$/, "$2");
  try {
    return new URL(value);
  } catch {
    throw new Error(
      "DATABASE_URL is not a valid connection URL. URL-encode special characters in the password (# as %23, / as %2F, ? as %3F, @ as %40) and leave out surrounding quotes.",
    );
  }
}

function stripSslParams(databaseUrl: string): string {
  const url = parseDatabaseUrl(databaseUrl);
  for (const param of SSL_URL_PARAMS) {
    url.searchParams.delete(param);
  }
  return url.toString();
}

function buildSsl(env: EnvLookup): ConnectionOptions | false {
  if (env("DB_SSL") === "false") {
    return false;
  }

  // Supabase signs its database certificates with its own CA. Download it from
  // Project Settings > Database > SSL Configuration and store the PEM in
  // DB_SSL_CA to get full certificate verification.
  const ca = env("DB_SSL_CA");
  if (ca) {
    return { ca: ca.replace(/\\n/g, "\n"), rejectUnauthorized: true };
  }

  // Without the CA the connection is still encrypted, but the server
  // certificate is not verified.
  return { rejectUnauthorized: false };
}

/**
 * Builds the `pg` pool settings.
 *
 * Production (Supabase): set DATABASE_URL to the Supavisor pooler connection
 * string. SSL is on by default for this path.
 *
 * Local development: leave DATABASE_URL unset and use the DB_* variables,
 * which point at the Postgres container from compose.yaml (no SSL).
 */
export function buildPoolConfig(env: EnvLookup): PoolConfig {
  const databaseUrl = env("DATABASE_URL");
  const poolMax = env("DB_POOL_MAX");
  const max = poolMax ? Number(poolMax) : undefined;

  if (databaseUrl) {
    return {
      connectionString: stripSslParams(databaseUrl),
      ssl: buildSsl(env),
      max,
    };
  }

  return {
    host: env("DB_HOST") ?? "localhost",
    port: Number(env("DB_PORT") ?? "5432"),
    user: env("DB_USERNAME") ?? "ajoflow",
    password: env("DB_PASSWORD") ?? "ajoflow_dev",
    database: env("DB_DATABASE") ?? "ajoflow",
    max,
  };
}
