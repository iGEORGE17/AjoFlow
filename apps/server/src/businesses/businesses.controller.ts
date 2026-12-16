import { Body, Controller, Get, Patch, Post, UseGuards, Version } from "@nestjs/common";
import { JwtAuthGuard } from "../auth/jwt-auth.guard.js";
import { CurrentUser } from "../common/current-user.decorator.js";
import { IdParam } from "../common/uuid.js";
import type { AuthenticatedUser } from "../common/current-user.decorator.js";
import { BusinessesService } from "./businesses.service.js";
import { CreateBusinessDto } from "./dto/create-business.dto.js";
import { InviteBusinessMemberDto } from "./dto/invite-member.dto.js";

@Controller({ path: "businesses", version: "1" })
@UseGuards(JwtAuthGuard)
export class BusinessesController {
  constructor(private readonly businesses: BusinessesService) {}

  @Post()
  @Version("1")
  create(@CurrentUser() user: AuthenticatedUser, @Body() dto: CreateBusinessDto) {
    return this.businesses.create(user.userId, dto);
  }

  @Get()
  @Version("1")
  list(@CurrentUser() user: AuthenticatedUser) {
    return this.businesses.list(user.userId);
  }

  @Get(":id")
  @Version("1")
  get(@CurrentUser() user: AuthenticatedUser, @IdParam() id: string) {
    return this.businesses.get(user.userId, id);
  }

  @Patch(":id")
  @Version("1")
  update(@CurrentUser() user: AuthenticatedUser, @IdParam() id: string, @Body() dto: Partial<CreateBusinessDto>) {
    return this.businesses.update(user.userId, id, dto);
  }

  @Get(":id/members")
  @Version("1")
  members(@CurrentUser() user: AuthenticatedUser, @IdParam() id: string) {
    return this.businesses.listMembers(user.userId, id);
  }

  @Post(":id/members")
  @Version("1")
  invite(@CurrentUser() user: AuthenticatedUser, @IdParam() id: string, @Body() dto: InviteBusinessMemberDto) {
    return this.businesses.inviteMember(user.userId, id, dto);
  }
}
