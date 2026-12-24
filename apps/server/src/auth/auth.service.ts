import { BadRequestException, ConflictException, Injectable, UnauthorizedException } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { JwtService } from "@nestjs/jwt";
import * as bcrypt from "bcryptjs";
import { and, desc, eq, gt, inArray, isNull, ne, or } from "drizzle-orm";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { type Database, InjectDb } from "../database/database.module.js";
import { businessMemberships, groups, passwordResets, refreshTokens, users } from "../database/schema.js";
import { MailerService } from "../mail/mailer.service.js";
import { AttemptLimiter } from "./attempt-limiter.js";
import type { ChangePasswordDto, DeactivateAccountDto, UpdateProfileDto } from "./dto/account.dto.js";
import { LoginDto } from "./dto/login.dto.js";
import { RegisterDto } from "./dto/register.dto.js";

type SessionUser = Pick<typeof users.$inferSelect, "id" | "fullName" | "email" | "phone">;

const MINUTE = 60 * 1000;
/** Wrong passwords allowed per account before it's paused for the rest of the window. */
const LOGIN_LIMIT = { max: 5, windowMs: 15 * MINUTE };
/** Password checks while signed in (changing the password, deactivating). */
const PASSWORD_CHECK_LIMIT = { max: 5, windowMs: 15 * MINUTE };
/** Reset emails one account can be sent. */
const RESET_REQUEST_LIMIT = { max: 3, windowMs: 60 * MINUTE };
const RESET_LINK_LIFETIME_MS = 60 * MINUTE;

/** How an identifier is counted: emails lower-cased, phones as typed. */
const subjectOf = (identifier: string) => {
  const trimmed = identifier.trim();
  return trimmed.includes("@") ? trimmed.toLowerCase() : trimmed.replace(/\s+/g, "");
};

// Compared against when an account doesn't exist, so a wrong guess takes as
// long either way and doesn't reveal which accounts exist.
let dummyHash: Promise<string> | null = null;
const getDummyHash = () => (dummyHash ??= bcrypt.hash(randomBytes(16).toString("hex"), 12));

@Injectable()
export class AuthService {
  constructor(
    @InjectDb() private readonly db: Database,
    private readonly jwt: JwtService,
    private readonly limiter: AttemptLimiter,
    private readonly mailer: MailerService,
    private readonly config: ConfigService,
  ) {}

  async register(dto: RegisterDto, userAgent?: string) {
    if (!dto.email && !dto.phone) {
      throw new BadRequestException({
        code: "IDENTIFIER_REQUIRED",
        message: "Email or phone number is required.",
      });
    }

    const email = dto.email?.trim().toLowerCase() ?? null;
    const phone = dto.phone?.trim() ?? null;
    const existing = await this.db.query.users.findFirst({
      columns: { id: true },
      where: or(
        email ? eq(users.email, email) : undefined,
        phone ? eq(users.phone, phone) : undefined,
      ),
    });
    if (existing) {
      throw new ConflictException({
        code: "USER_EXISTS",
        message: "A user already exists with that email or phone.",
      });
    }

    const [user] = await this.db
      .insert(users)
      .values({
        id: randomUUID(),
        fullName: dto.fullName.trim(),
        email,
        phone,
        passwordHash: await bcrypt.hash(dto.password, 12),
        status: "active",
      })
      .returning();

    return this.issueSession(user!, userAgent);
  }

  async login(dto: LoginDto, userAgent?: string) {
    const identifier = dto.identifier.trim().toLowerCase();
    const subject = subjectOf(dto.identifier);
    await this.limiter.assertAllowed("login", subject, LOGIN_LIMIT.max, LOGIN_LIMIT.windowMs);
    const user = await this.db.query.users.findFirst({
      where: identifier.includes("@")
        ? eq(users.email, identifier)
        : eq(users.phone, dto.identifier.trim()),
    });
    const passwordMatches = user
      ? await bcrypt.compare(dto.password, user.passwordHash)
      : (await bcrypt.compare(dto.password, await getDummyHash()), false);
    if (!user || !passwordMatches) {
      await this.limiter.record("login", subject, false);
      throw new UnauthorizedException({
        code: "INVALID_CREDENTIALS",
        message: "The identifier or password is incorrect.",
      });
    }
    if (user.status !== "active") {
      throw new UnauthorizedException({
        code: "ACCOUNT_INACTIVE",
        message: "This account is not active.",
      });
    }

    await this.limiter.clear("login", subject);
    return this.issueSession(user, userAgent);
  }

  async refresh(refreshToken: string, userAgent?: string) {
    // Revoke and validate in one statement so a token can be used only once,
    // even by concurrent requests.
    const [revoked] = await this.db
      .update(refreshTokens)
      .set({ revokedAt: new Date() })
      .where(
        and(
          eq(refreshTokens.tokenHash, this.hashToken(refreshToken)),
          isNull(refreshTokens.revokedAt),
          gt(refreshTokens.expiresAt, new Date()),
        ),
      )
      .returning({ userId: refreshTokens.userId, userAgent: refreshTokens.userAgent });
    const user = revoked
      ? await this.db.query.users.findFirst({ where: eq(users.id, revoked.userId) })
      : undefined;
    // A deactivated account can't renew its session.
    if (!user || user.status !== "active") {
      throw new UnauthorizedException({
        code: "INVALID_REFRESH_TOKEN",
        message: "The refresh token is invalid or expired.",
      });
    }
    return this.issueSession(user, userAgent ?? revoked?.userAgent ?? undefined);
  }

  async logout(refreshToken: string): Promise<{ loggedOut: true }> {
    await this.db
      .update(refreshTokens)
      .set({ revokedAt: new Date() })
      .where(
        and(
          eq(refreshTokens.tokenHash, this.hashToken(refreshToken)),
          isNull(refreshTokens.revokedAt),
        ),
      );
    return { loggedOut: true };
  }

  async me(userId: string) {
    const user = await this.db.query.users.findFirst({
      columns: {
        id: true,
        fullName: true,
        email: true,
        phone: true,
        status: true,
        emailVerifiedAt: true,
        phoneVerifiedAt: true,
        createdAt: true,
      },
      where: eq(users.id, userId),
    });
    if (!user) {
      throw new UnauthorizedException({ code: "UNAUTHORIZED", message: "User not found." });
    }
    return user;
  }

  async updateProfile(userId: string, dto: UpdateProfileDto) {
    const current = await this.db.query.users.findFirst({ where: eq(users.id, userId) });
    if (!current) throw new UnauthorizedException({ code: "UNAUTHORIZED", message: "User not found." });
    const email = dto.email === undefined ? current.email : dto.email.trim().toLowerCase() || null;
    const phone = dto.phone === undefined ? current.phone : dto.phone.trim() || null;
    if (!email && !phone) {
      throw new BadRequestException({
        code: "IDENTIFIER_REQUIRED",
        message: "Keep an email or a phone number: you sign in with one of them.",
      });
    }
    const taken = await this.db.query.users.findFirst({
      columns: { id: true },
      where: and(
        ne(users.id, userId),
        or(
          email && email !== current.email ? eq(users.email, email) : undefined,
          phone && phone !== current.phone ? eq(users.phone, phone) : undefined,
        ),
      ),
    });
    if (taken && ((email && email !== current.email) || (phone && phone !== current.phone))) {
      throw new ConflictException({
        code: "USER_EXISTS",
        message: "Another account already uses that email or phone number.",
      });
    }
    await this.db
      .update(users)
      .set({
        ...(dto.fullName !== undefined && { fullName: dto.fullName.trim() }),
        email,
        phone,
        // A changed email or phone hasn't been verified.
        ...(email !== current.email && { emailVerifiedAt: null }),
        ...(phone !== current.phone && { phoneVerifiedAt: null }),
      })
      .where(eq(users.id, userId));
    return this.me(userId);
  }

  /** Changes the password and signs out every other session. */
  async changePassword(userId: string, dto: ChangePasswordDto) {
    await this.limiter.assertAllowed("password-check", userId, PASSWORD_CHECK_LIMIT.max, PASSWORD_CHECK_LIMIT.windowMs);
    const user = await this.db.query.users.findFirst({ where: eq(users.id, userId) });
    if (!user || !(await bcrypt.compare(dto.currentPassword, user.passwordHash))) {
      await this.limiter.record("password-check", userId, false);
      throw new BadRequestException({ code: "WRONG_PASSWORD", message: "Your current password is incorrect." });
    }
    if (await bcrypt.compare(dto.newPassword, user.passwordHash)) {
      throw new BadRequestException({ code: "SAME_PASSWORD", message: "Choose a password you haven’t been using." });
    }
    await this.db.update(users).set({ passwordHash: await bcrypt.hash(dto.newPassword, 12) }).where(eq(users.id, userId));
    const signedOut = await this.revokeSessions(userId, dto.refreshToken);
    return { changed: true as const, signedOutSessions: signedOut };
  }

  /** The user's signed-in sessions, newest first; `current` marks this one. */
  async sessions(userId: string, refreshToken?: string) {
    const currentHash = refreshToken ? this.hashToken(refreshToken) : null;
    const rows = await this.db
      .select({
        id: refreshTokens.id,
        tokenHash: refreshTokens.tokenHash,
        userAgent: refreshTokens.userAgent,
        lastActiveAt: refreshTokens.createdAt,
      })
      .from(refreshTokens)
      .where(and(eq(refreshTokens.userId, userId), isNull(refreshTokens.revokedAt), gt(refreshTokens.expiresAt, new Date())))
      .orderBy(desc(refreshTokens.createdAt));
    return rows.map(({ tokenHash, ...session }) => ({ ...session, current: tokenHash === currentHash }));
  }

  async signOutOtherSessions(userId: string, refreshToken?: string) {
    return { signedOutSessions: await this.revokeSessions(userId, refreshToken) };
  }

  /**
   * Closes the account: it can no longer sign in, and every session ends.
   * Refused while the user owns a business with circles still running, so
   * no circle is left without its organizer.
   */
  async deactivate(userId: string, dto: DeactivateAccountDto) {
    await this.limiter.assertAllowed("password-check", userId, PASSWORD_CHECK_LIMIT.max, PASSWORD_CHECK_LIMIT.windowMs);
    const user = await this.db.query.users.findFirst({ where: eq(users.id, userId) });
    if (!user || !(await bcrypt.compare(dto.password, user.passwordHash))) {
      await this.limiter.record("password-check", userId, false);
      throw new BadRequestException({ code: "WRONG_PASSWORD", message: "Your password is incorrect." });
    }
    const owned = await this.db
      .select({ businessId: businessMemberships.businessId })
      .from(businessMemberships)
      .where(and(eq(businessMemberships.userId, userId), eq(businessMemberships.role, "owner"), eq(businessMemberships.status, "active")));
    if (owned.length > 0) {
      const running = await this.db.$count(
        groups,
        and(inArray(groups.businessId, owned.map((row) => row.businessId)), inArray(groups.status, ["active", "paused"])),
      );
      if (running > 0) {
        throw new ConflictException({
          code: "HAS_RUNNING_CIRCLES",
          message: `You organize ${running} circle${running === 1 ? "" : "s"} that ${running === 1 ? "is" : "are"} still running. Complete or archive ${running === 1 ? "it" : "them"} first.`,
        });
      }
    }
    await this.db.update(users).set({ status: "inactive" }).where(eq(users.id, userId));
    await this.revokeSessions(userId);
    return { deactivated: true as const };
  }

  /** Whether reset emails can be sent, and where else to get help. */
  passwordResetOptions() {
    return {
      emailEnabled: this.mailer.enabled,
      supportEmail: this.config.get<string>("SUPPORT_EMAIL")?.trim() || null,
      supportWhatsapp: this.config.get<string>("SUPPORT_WHATSAPP")?.trim() || null,
    };
  }

  /**
   * Emails a one-time reset link to the account with this email. Answers
   * the same whether or not the account exists, so it can't be used to find
   * out who has one. Accounts without an email (phone sign-ups) need support.
   */
  async requestPasswordReset(identifier: string): Promise<{ requested: true }> {
    const subject = subjectOf(identifier);
    await this.limiter.assertAllowed("reset-request", subject, RESET_REQUEST_LIMIT.max, RESET_REQUEST_LIMIT.windowMs, true);
    await this.limiter.record("reset-request", subject, true);
    const appUrl = this.mailer.appUrl;
    if (!this.mailer.enabled || !appUrl) return { requested: true };

    const user = await this.db.query.users.findFirst({
      columns: { id: true, fullName: true, email: true, status: true },
      where: subject.includes("@") ? eq(users.email, subject) : eq(users.phone, subject),
    });
    if (!user?.email || user.status !== "active") return { requested: true };

    const token = randomBytes(32).toString("hex");
    await this.db.transaction(async (tx) => {
      // Only the newest link works.
      await tx.update(passwordResets).set({ usedAt: new Date() }).where(and(eq(passwordResets.userId, user.id), isNull(passwordResets.usedAt)));
      await tx.insert(passwordResets).values({
        userId: user.id,
        tokenHash: this.hashToken(token),
        expiresAt: new Date(Date.now() + RESET_LINK_LIFETIME_MS),
      });
    });
    // The link is built from APP_URL, never from the request, so nobody can
    // have AjoFlow email someone a link to another site.
    await this.mailer.sendPasswordReset(user.email, user.fullName, `${appUrl}/?reset=${token}`);
    return { requested: true };
  }

  /** Sets a new password from a reset link, then signs out every session. */
  async resetPassword(token: string, newPassword: string): Promise<{ reset: true }> {
    const now = new Date();
    const userId = await this.db.transaction(async (tx) => {
      // Claiming the link and checking it happen in one statement, so it works once.
      const [claimed] = await tx
        .update(passwordResets)
        .set({ usedAt: now })
        .where(and(eq(passwordResets.tokenHash, this.hashToken(token)), isNull(passwordResets.usedAt), gt(passwordResets.expiresAt, now)))
        .returning({ userId: passwordResets.userId });
      const user = claimed
        ? await tx.query.users.findFirst({ columns: { id: true, status: true }, where: eq(users.id, claimed.userId) })
        : undefined;
      if (!user || user.status !== "active") {
        throw new BadRequestException({
          code: "INVALID_RESET_LINK",
          message: "This reset link has expired or has already been used. Ask for a new one.",
        });
      }
      await tx.update(users).set({ passwordHash: await bcrypt.hash(newPassword, 12) }).where(eq(users.id, user.id));
      return user.id;
    });
    await this.revokeSessions(userId);
    const user = await this.db.query.users.findFirst({ columns: { email: true, phone: true }, where: eq(users.id, userId) });
    // A fresh password shouldn't stay locked out by earlier wrong guesses.
    for (const identifier of [user?.email, user?.phone]) {
      if (identifier) await this.limiter.clear("login", subjectOf(identifier));
    }
    return { reset: true };
  }

  /** Revokes the user's active sessions, except the one holding `keep`. */
  private async revokeSessions(userId: string, keep?: string): Promise<number> {
    const revoked = await this.db
      .update(refreshTokens)
      .set({ revokedAt: new Date() })
      .where(and(
        eq(refreshTokens.userId, userId),
        isNull(refreshTokens.revokedAt),
        keep ? ne(refreshTokens.tokenHash, this.hashToken(keep)) : undefined,
      ))
      .returning({ id: refreshTokens.id });
    return revoked.length;
  }

  private async issueSession(user: SessionUser, userAgent?: string) {
    const accessToken = await this.jwt.signAsync({
      sub: user.id,
      email: user.email,
    });

    const refreshToken = randomBytes(48).toString("hex");
    const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
    await this.db.insert(refreshTokens).values({
      userId: user.id,
      tokenHash: this.hashToken(refreshToken),
      expiresAt,
      userAgent: userAgent?.slice(0, 300) || null,
    });

    return {
      accessToken,
      refreshToken,
      expiresIn: 900,
      user: {
        id: user.id,
        fullName: user.fullName,
        email: user.email,
        phone: user.phone,
      },
    };
  }

  private hashToken(token: string): string {
    return createHash("sha256").update(token).digest("hex");
  }
}
