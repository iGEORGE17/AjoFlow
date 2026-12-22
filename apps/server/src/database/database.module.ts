import {
  Global,
  Inject,
  Logger,
  Module,
  type OnApplicationShutdown,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { buildPoolConfig } from "./database.config.js";
import * as schema from "./schema.js";

export const DRIZZLE = Symbol("DRIZZLE");

export type Database = NodePgDatabase<typeof schema> & { $client: Pool };
export type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];
/** Either the database or an open transaction; both run the same queries. */
export type DbExecutor = Database | Transaction;

/**
 * Supabase's Session pooler (port 5432) gives each client its own server
 * connection and allows only `pool_size` of them (15 on small plans). Every
 * serverless instance keeps its own pool open, so a deployment on it soon
 * fails every query with "max clients reached in session mode". The app
 * belongs on the Transaction pooler (port 6543); the Session pooler is for
 * migrations, which need its stable connection for their advisory lock.
 */
function warnOnSessionPoolerInServerless(
  connectionString: string | undefined,
  serverless: boolean,
): void {
  if (!connectionString || !serverless) return;
  const url = new URL(connectionString);
  if (url.hostname.endsWith(".pooler.supabase.com") && (url.port || "5432") === "5432") {
    new Logger("Database").warn(
      "DATABASE_URL points at Supabase's Session pooler (port 5432), which runs out of connections under serverless traffic. Use the Transaction pooler string (port 6543) for the deployed server.",
    );
  }
}

/** Injects the Drizzle database. */
export const InjectDb = () => Inject(DRIZZLE);

@Global()
@Module({
  providers: [
    {
      provide: DRIZZLE,
      inject: [ConfigService],
      useFactory: (config: ConfigService): Database => {
        const poolConfig = buildPoolConfig((key) => config.get<string>(key));
        warnOnSessionPoolerInServerless(poolConfig.connectionString, Boolean(config.get<string>("VERCEL")));
        const pool = new Pool(poolConfig);
        // An idle client losing its connection emits "error" on the pool.
        // Without a listener that would crash the process.
        pool.on("error", (error) => {
          new Logger("Database").error(`Idle database client error: ${error.message}`);
        });
        return drizzle({ client: pool, schema });
      },
    },
  ],
  exports: [DRIZZLE],
})
export class DatabaseModule implements OnApplicationShutdown {
  constructor(@InjectDb() private readonly db: Database) {}

  async onApplicationShutdown(): Promise<void> {
    await this.db.$client.end();
  }
}
