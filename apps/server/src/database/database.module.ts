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

/** Injects the Drizzle database. */
export const InjectDb = () => Inject(DRIZZLE);

@Global()
@Module({
  providers: [
    {
      provide: DRIZZLE,
      inject: [ConfigService],
      useFactory: (config: ConfigService): Database => {
        const pool = new Pool(buildPoolConfig((key) => config.get<string>(key)));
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
