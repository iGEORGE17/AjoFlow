import { Body, Controller, Get, HttpCode, Post, Put, UseGuards, Version } from "@nestjs/common";
import { JwtAuthGuard } from "../auth/jwt-auth.guard.js";
import { CurrentUser } from "../common/current-user.decorator.js";
import type { AuthenticatedUser } from "../common/current-user.decorator.js";
import { MarkNotificationsReadDto } from "./dto/mark-notifications-read.dto.js";
import { NotificationPreferencesDto } from "./dto/notification-preferences.dto.js";
import { NotificationsService } from "./notifications.service.js";

@Controller({ version: "1" })
@UseGuards(JwtAuthGuard)
export class NotificationsController {
  constructor(private readonly notifications: NotificationsService) {}

  @Get("notifications")
  @Version("1")
  list(@CurrentUser() user: AuthenticatedUser) {
    return this.notifications.list(user.userId);
  }

  @Get("notifications/preferences")
  @Version("1")
  preferences(@CurrentUser() user: AuthenticatedUser) {
    return this.notifications.preferences(user.userId);
  }

  @Put("notifications/preferences")
  @Version("1")
  setPreferences(@CurrentUser() user: AuthenticatedUser, @Body() dto: NotificationPreferencesDto) {
    return this.notifications.setPreferences(user.userId, dto.muted);
  }

  @Get("notifications/unread-count")
  @Version("1")
  unreadCount(@CurrentUser() user: AuthenticatedUser) {
    return this.notifications.unreadCount(user.userId);
  }

  @Post("notifications/read")
  @Version("1")
  @HttpCode(200)
  markRead(@CurrentUser() user: AuthenticatedUser, @Body() dto: MarkNotificationsReadDto) {
    return this.notifications.markRead(user.userId, dto.keys);
  }

  @Post("notifications/read-all")
  @Version("1")
  @HttpCode(200)
  markAllRead(@CurrentUser() user: AuthenticatedUser) {
    return this.notifications.markAllRead(user.userId);
  }
}
