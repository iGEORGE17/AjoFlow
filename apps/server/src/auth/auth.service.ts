import { BadRequestException, ConflictException, Injectable, UnauthorizedException } from "@nestjs/common";
import { JwtService } from "@nestjs/jwt";
import * as bcrypt from "bcryptjs";
import { and, eq, gt, isNull, or } from "drizzle-orm";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { type Database, InjectDb } from "../database/database.module.js";
import { refreshTokens, users } from "../database/schema.js";
import { LoginDto } from "./dto/login.dto.js";
import { RegisterDto } from "./dto/register.dto.js";

type SessionUser = Pick<typeof users.$inferSelect, "id" | "fullName" | "email" | "phone">;

@Injectable()
export class AuthService {
  constructor(
    @InjectDb() private readonly db: Database,
    private readonly jwt: JwtService,
  ) {}

  async register(dto: RegisterDto) {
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

    return this.issueSession(user!);
  }

  async login(dto: LoginDto) {
    const identifier = dto.identifier.trim().toLowerCase();
    const user = await this.db.query.users.findFirst({
      where: identifier.includes("@")
        ? eq(users.email, identifier)
        : eq(users.phone, dto.identifier.trim()),
    });
    if (!user || !(await bcrypt.compare(dto.password, user.passwordHash))) {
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

    return this.issueSession(user);
  }

  async refresh(refreshToken: string) {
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
      .returning({ userId: refreshTokens.userId });
    const user = revoked
      ? await this.db.query.users.findFirst({ where: eq(users.id, revoked.userId) })
      : undefined;
    if (!user) {
      throw new UnauthorizedException({
        code: "INVALID_REFRESH_TOKEN",
        message: "The refresh token is invalid or expired.",
      });
    }
    return this.issueSession(user);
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

  private async issueSession(user: SessionUser) {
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
