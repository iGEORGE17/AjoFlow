import { Body, Controller, Delete, Get, Param, Patch, Post, UseGuards, Version } from "@nestjs/common";
import { JwtAuthGuard } from "../auth/jwt-auth.guard.js";
import { CurrentUser } from "../common/current-user.decorator.js";
import { IdParam, OptionalIdQuery } from "../common/uuid.js";
import type { AuthenticatedUser } from "../common/current-user.decorator.js";
import { AddGroupMemberDto } from "./dto/add-group-member.dto.js";
import { CreateGroupDto } from "./dto/create-group.dto.js";
import { UpdateGroupDto } from "./dto/update-group.dto.js";
import { GroupsService } from "./groups.service.js";

@Controller({ path: "groups", version: "1" })
@UseGuards(JwtAuthGuard)
export class GroupsController {
  constructor(private readonly groups: GroupsService) {}

  @Post()
  @Version("1")
  create(@CurrentUser() user: AuthenticatedUser, @Body() dto: CreateGroupDto) {
    return this.groups.create(user.userId, dto);
  }

  @Get()
  @Version("1")
  list(@CurrentUser() user: AuthenticatedUser, @OptionalIdQuery("businessId") businessId?: string) {
    return this.groups.list(user.userId, businessId);
  }

  @Get("memberships")
  @Version("1")
  listMyMemberships(@CurrentUser() user: AuthenticatedUser) {
    return this.groups.listMyMemberships(user.userId);
  }

  @Get("invitations/:code")
  @Version("1")
  previewInvitation(@Param("code") code: string) {
    return this.groups.previewInvitation(code);
  }

  @Post("invitations/:code/accept")
  @Version("1")
  acceptInvitation(@CurrentUser() user: AuthenticatedUser, @Param("code") code: string) {
    return this.groups.acceptInvitation(user.userId, code);
  }

  @Get(":id")
  @Version("1")
  get(@CurrentUser() user: AuthenticatedUser, @IdParam() id: string) {
    return this.groups.get(user.userId, id);
  }

  @Patch(":id")
  @Version("1")
  update(@CurrentUser() user: AuthenticatedUser, @IdParam() id: string, @Body() dto: UpdateGroupDto) {
    return this.groups.update(user.userId, id, dto);
  }

  @Post(":id/archive")
  @Version("1")
  archive(@CurrentUser() user: AuthenticatedUser, @IdParam() id: string) {
    return this.groups.archive(user.userId, id);
  }

  @Get(":id/members")
  @Version("1")
  members(@CurrentUser() user: AuthenticatedUser, @IdParam() id: string) {
    return this.groups.listMembers(user.userId, id);
  }

  @Post(":id/members")
  @Version("1")
  addMember(@CurrentUser() user: AuthenticatedUser, @IdParam() id: string, @Body() dto: AddGroupMemberDto) {
    return this.groups.addMember(user.userId, id, dto);
  }

  @Delete(":id/members/:memberId")
  @Version("1")
  endMembership(
    @CurrentUser() user: AuthenticatedUser,
    @IdParam() id: string,
    @IdParam("memberId") memberId: string,
  ) {
    return this.groups.endMembership(user.userId, id, memberId);
  }

  @Get(":id/summary")
  @Version("1")
  summary(@CurrentUser() user: AuthenticatedUser, @IdParam() id: string) {
    return this.groups.summary(user.userId, id);
  }
}
