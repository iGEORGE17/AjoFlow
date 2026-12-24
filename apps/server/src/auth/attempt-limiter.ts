import { HttpException, HttpStatus, Injectable } from "@nestjs/common";
import { and, asc, eq, gte, lt } from "drizzle-orm";
import { type Database, InjectDb } from "../database/database.module.js";
import { authAttempts } from "../database/schema.js";

// Slows down repeated attempts against one account: wrong passwords, and
// password reset requests. Counted per account (email, phone or user id),
// not per IP address: requests reach the API through the web app's proxy,
// so many people can share an address, and per-IP limits would lock them
// out together. Attempts are kept in the database because serverless
// instances don't share memory, and are cleared after a day.

const KEEP_MS = 24 * 60 * 60 * 1000;

@Injectable()
export class AttemptLimiter {
  constructor(@InjectDb() private readonly db: Database) {}

  /**
   * Refuses with 429 when `subject` already has `max` attempts in the
   * window: failed ones only, unless `countAll`.
   */
  async assertAllowed(scope: string, subject: string, max: number, windowMs: number, countAll = false): Promise<void> {
    const now = Date.now();
    const recent = await this.db
      .select({ createdAt: authAttempts.createdAt })
      .from(authAttempts)
      .where(and(
        eq(authAttempts.scope, scope),
        eq(authAttempts.subject, subject),
        gte(authAttempts.createdAt, new Date(now - windowMs)),
        countAll ? undefined : eq(authAttempts.succeeded, false),
      ))
      .orderBy(asc(authAttempts.createdAt))
      .limit(max);
    if (recent.length < max) return;
    // Allowed again once the oldest counted attempt leaves the window.
    const retryAfterSeconds = Math.max(1, Math.ceil((recent[0]!.createdAt.getTime() + windowMs - now) / 1000));
    const minutes = Math.ceil(retryAfterSeconds / 60);
    throw new HttpException(
      {
        code: "TOO_MANY_ATTEMPTS",
        message: `Too many attempts. Try again in ${minutes} minute${minutes === 1 ? "" : "s"}.`,
        retryAfterSeconds,
      },
      HttpStatus.TOO_MANY_REQUESTS,
    );
  }

  async record(scope: string, subject: string, succeeded: boolean): Promise<void> {
    await this.db.insert(authAttempts).values({ scope, subject, succeeded });
    await this.db
      .delete(authAttempts)
      .where(and(eq(authAttempts.scope, scope), eq(authAttempts.subject, subject), lt(authAttempts.createdAt, new Date(Date.now() - KEEP_MS))));
  }

  /** Forgets failed attempts, e.g. after a successful sign-in. */
  async clear(scope: string, subject: string): Promise<void> {
    await this.db
      .delete(authAttempts)
      .where(and(eq(authAttempts.scope, scope), eq(authAttempts.subject, subject), eq(authAttempts.succeeded, false)));
  }
}
