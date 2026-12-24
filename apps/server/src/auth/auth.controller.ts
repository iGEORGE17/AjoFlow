import { Body, Controller, Get, Headers, HttpCode, Patch, Post, UseGuards, Version } from "@nestjs/common";
import { AuthService } from "./auth.service.js";
import { CurrentUser, type AuthenticatedUser } from "../common/current-user.decorator.js";
import { JwtAuthGuard } from "./jwt-auth.guard.js";
import { LoginDto } from "./dto/login.dto.js";
import { RegisterDto } from "./dto/register.dto.js";
import { RefreshDto } from "./dto/refresh.dto.js";
import { ChangePasswordDto, CurrentSessionDto, DeactivateAccountDto, ForgotPasswordDto, ResetPasswordDto, UpdateProfileDto } from "./dto/account.dto.js";

@Controller({ path: "auth", version: "1" })
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Post("register")
  @Version("1")
  register(@Body() dto: RegisterDto, @Headers("user-agent") userAgent?: string) {
    return this.auth.register(dto, userAgent);
  }

  @Post("login")
  @Version("1")
  login(@Body() dto: LoginDto, @Headers("user-agent") userAgent?: string) {
    return this.auth.login(dto, userAgent);
  }

  @Post("refresh")
  @Version("1")
  refresh(@Body() dto: RefreshDto, @Headers("user-agent") userAgent?: string) {
    return this.auth.refresh(dto.refreshToken, userAgent);
  }

  @Post("logout")
  @Version("1")
  logout(@Body() dto: RefreshDto) {
    return this.auth.logout(dto.refreshToken);
  }

  /** Public: whether reset emails are available, and support contacts otherwise. */
  @Get("password/reset-options")
  @Version("1")
  passwordResetOptions() {
    return this.auth.passwordResetOptions();
  }

  @Post("password/forgot")
  @Version("1")
  @HttpCode(200)
  forgotPassword(@Body() dto: ForgotPasswordDto) {
    return this.auth.requestPasswordReset(dto.identifier);
  }

  @Post("password/reset")
  @Version("1")
  @HttpCode(200)
  resetPassword(@Body() dto: ResetPasswordDto) {
    return this.auth.resetPassword(dto.token, dto.newPassword);
  }

  @Get("me")
  @Version("1")
  @UseGuards(JwtAuthGuard)
  me(@CurrentUser() user: AuthenticatedUser) {
    return this.auth.me(user.userId);
  }

  @Patch("me")
  @Version("1")
  @UseGuards(JwtAuthGuard)
  updateProfile(@CurrentUser() user: AuthenticatedUser, @Body() dto: UpdateProfileDto) {
    return this.auth.updateProfile(user.userId, dto);
  }

  @Post("password")
  @Version("1")
  @HttpCode(200)
  @UseGuards(JwtAuthGuard)
  changePassword(@CurrentUser() user: AuthenticatedUser, @Body() dto: ChangePasswordDto) {
    return this.auth.changePassword(user.userId, dto);
  }

  /** Lists sessions. A POST so the web proxy can add the current refresh token. */
  @Post("sessions")
  @Version("1")
  @HttpCode(200)
  @UseGuards(JwtAuthGuard)
  sessions(@CurrentUser() user: AuthenticatedUser, @Body() dto: CurrentSessionDto) {
    return this.auth.sessions(user.userId, dto.refreshToken);
  }

  @Post("sessions/sign-out-others")
  @Version("1")
  @HttpCode(200)
  @UseGuards(JwtAuthGuard)
  signOutOthers(@CurrentUser() user: AuthenticatedUser, @Body() dto: CurrentSessionDto) {
    return this.auth.signOutOtherSessions(user.userId, dto.refreshToken);
  }

  @Post("deactivate")
  @Version("1")
  @HttpCode(200)
  @UseGuards(JwtAuthGuard)
  deactivate(@CurrentUser() user: AuthenticatedUser, @Body() dto: DeactivateAccountDto) {
    return this.auth.deactivate(user.userId, dto);
  }
}
