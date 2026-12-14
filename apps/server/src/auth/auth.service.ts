import { BadRequestException, ConflictException, Injectable, UnauthorizedException } from "@nestjs/common";
import { JwtService } from "@nestjs/jwt";
import { InjectRepository } from "@nestjs/typeorm";
import * as bcrypt from "bcryptjs";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { Repository } from "typeorm";
import { RefreshToken } from "../entities/refresh-token.entity.js";
import { User } from "../entities/user.entity.js";
import { LoginDto } from "./dto/login.dto.js";
import { RegisterDto } from "./dto/register.dto.js";

@Injectable()
export class AuthService {
  constructor(
    @InjectRepository(User) private readonly users: Repository<User>,
    @InjectRepository(RefreshToken) private readonly refreshTokens: Repository<RefreshToken>,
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
    const existing = email
      ? await this.users.findOne({ where: [{ email }, ...(phone ? [{ phone }] : [])] })
      : phone
        ? await this.users.findOne({ where: { phone } })
        : null;
    if (existing) {
      throw new ConflictException({
        code: "USER_EXISTS",
        message: "A user already exists with that email or phone.",
      });
    }

    const user = this.users.create({
      id: randomUUID(),
      fullName: dto.fullName.trim(),
      email,
      phone,
      passwordHash: await bcrypt.hash(dto.password, 12),
      status: "active",
      emailVerifiedAt: null,
      phoneVerifiedAt: null,
    });
    await this.users.save(user);

    return this.issueSession(user);
  }

  async login(dto: LoginDto) {
    const identifier = dto.identifier.trim().toLowerCase();
    const user = await this.users.findOne({
      where: identifier.includes("@") ? { email: identifier } : { phone: dto.identifier.trim() },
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
    const tokenHash = this.hashToken(refreshToken);
    const stored = await this.refreshTokens.findOne({
      where: { tokenHash },
      relations: { user: true },
    });
    if (!stored || stored.revokedAt || stored.expiresAt <= new Date()) {
      throw new UnauthorizedException({
        code: "INVALID_REFRESH_TOKEN",
        message: "The refresh token is invalid or expired.",
      });
    }

    stored.revokedAt = new Date();
    await this.refreshTokens.save(stored);
    return this.issueSession(stored.user);
  }

  async logout(refreshToken: string): Promise<{ loggedOut: true }> {
    const tokenHash = this.hashToken(refreshToken);
    const stored = await this.refreshTokens.findOne({ where: { tokenHash } });
    if (stored) {
      stored.revokedAt = new Date();
      await this.refreshTokens.save(stored);
    }
    return { loggedOut: true };
  }

  async me(userId: string) {
    const user = await this.users.findOne({ where: { id: userId } });
    if (!user) {
      throw new UnauthorizedException({ code: "UNAUTHORIZED", message: "User not found." });
    }
    return {
      id: user.id,
      fullName: user.fullName,
      email: user.email,
      phone: user.phone,
      status: user.status,
      emailVerifiedAt: user.emailVerifiedAt,
      phoneVerifiedAt: user.phoneVerifiedAt,
      createdAt: user.createdAt,
    };
  }

  private async issueSession(user: User) {
    const accessToken = await this.jwt.signAsync({
      sub: user.id,
      email: user.email,
    });

    const refreshToken = randomBytes(48).toString("hex");
    const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
    await this.refreshTokens.save(
      this.refreshTokens.create({
        user,
        tokenHash: this.hashToken(refreshToken),
        expiresAt,
        revokedAt: null,
      }),
    );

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
