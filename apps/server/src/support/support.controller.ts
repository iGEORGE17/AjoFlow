import { Body, Controller, Get, HttpCode, Post, Query, UseGuards, Version } from "@nestjs/common";
import { JwtAuthGuard } from "../auth/jwt-auth.guard.js";
import { CurrentUser } from "../common/current-user.decorator.js";
import type { AuthenticatedUser } from "../common/current-user.decorator.js";
import { IdParam } from "../common/uuid.js";
import { CreateSupportTicketDto, SupportInboxQueryDto, SupportReplyDto } from "./dto/support.dto.js";
import { SupportService } from "./support.service.js";

@Controller({ path: "support", version: "1" })
@UseGuards(JwtAuthGuard)
export class SupportController {
  constructor(private readonly support: SupportService) {}

  @Get("contact")
  @Version("1")
  contact(@CurrentUser() user: AuthenticatedUser) {
    return this.support.contact(user.userId);
  }

  @Get("tickets")
  @Version("1")
  mine(@CurrentUser() user: AuthenticatedUser) {
    return this.support.listMine(user.userId);
  }

  @Post("tickets")
  @Version("1")
  create(@CurrentUser() user: AuthenticatedUser, @Body() dto: CreateSupportTicketDto) {
    return this.support.create(user.userId, dto);
  }

  @Get("inbox")
  @Version("1")
  inbox(@CurrentUser() user: AuthenticatedUser, @Query() query: SupportInboxQueryDto) {
    return this.support.inbox(user.userId, query.status);
  }

  @Get("tickets/:id")
  @Version("1")
  get(@CurrentUser() user: AuthenticatedUser, @IdParam() id: string) {
    return this.support.get(user.userId, id);
  }

  @Post("tickets/:id/messages")
  @Version("1")
  reply(@CurrentUser() user: AuthenticatedUser, @IdParam() id: string, @Body() dto: SupportReplyDto) {
    return this.support.reply(user.userId, id, dto.body);
  }

  @Post("tickets/:id/resolve")
  @Version("1")
  @HttpCode(200)
  resolve(@CurrentUser() user: AuthenticatedUser, @IdParam() id: string) {
    return this.support.resolve(user.userId, id);
  }
}
