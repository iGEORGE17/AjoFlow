import { Module } from "@nestjs/common";
import { ConfigModule, ConfigService } from "@nestjs/config";
import { JwtModule } from "@nestjs/jwt";
import { PassportModule } from "@nestjs/passport";
import { AuthController } from "./auth.controller.js";
import { AttemptLimiter } from "./attempt-limiter.js";
import { AuthService } from "./auth.service.js";
import { MailerService } from "../mail/mailer.service.js";
import { resolveJwtSecret } from "./jwt-secret.js";
import { JwtStrategy } from "./jwt.strategy.js";

@Module({
  imports: [
    PassportModule,
    JwtModule.registerAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        secret: resolveJwtSecret((key) => config.get<string>(key)),
        signOptions: { expiresIn: "15m" },
      }),
    }),
  ],
  controllers: [AuthController],
  providers: [AuthService, JwtStrategy, AttemptLimiter, MailerService],
  exports: [AuthService, JwtModule],
})
export class AuthModule {}
