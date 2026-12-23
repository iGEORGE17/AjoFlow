import { BadRequestException, Body, Controller, Get, Headers, Patch, Post, UseGuards, Version } from "@nestjs/common";
import { JwtAuthGuard } from "../auth/jwt-auth.guard.js";
import { CurrentUser } from "../common/current-user.decorator.js";
import { IdParam, OptionalIdQuery } from "../common/uuid.js";
import type { AuthenticatedUser } from "../common/current-user.decorator.js";
import { CreateContributionPlanDto } from "./dto/create-plan.dto.js";
import { UpdateContributionPlanDto } from "./dto/update-plan.dto.js";
import { RecordContributionDto } from "./dto/record-contribution.dto.js";
import { ReverseContributionDto } from "./dto/reverse-contribution.dto.js";
import { ContributionsService } from "./contributions.service.js";

@Controller({ version: "1" })
@UseGuards(JwtAuthGuard)
export class ContributionsController {
  constructor(private readonly contributions: ContributionsService) {}

  @Post("groups/:id/contribution-plans")
  @Version("1")
  createPlan(
    @CurrentUser() user: AuthenticatedUser,
    @IdParam() id: string,
    @Body() dto: CreateContributionPlanDto,
  ) {
    return this.contributions.createPlan(user.userId, id, dto);
  }

  @Patch("contribution-plans/:id")
  @Version("1")
  updatePlan(
    @CurrentUser() user: AuthenticatedUser,
    @IdParam() id: string,
    @Body() dto: UpdateContributionPlanDto,
  ) {
    return this.contributions.updatePlan(user.userId, id, dto);
  }

  @Get("groups/:id/contribution-plans")
  @Version("1")
  listPlans(@CurrentUser() user: AuthenticatedUser, @IdParam() id: string) {
    return this.contributions.listPlans(user.userId, id);
  }

  @Get("groups/:id/dues")
  @Version("1")
  listDues(@CurrentUser() user: AuthenticatedUser, @IdParam() id: string) {
    return this.contributions.listDues(user.userId, id);
  }

  @Post("contributions")
  @Version("1")
  record(
    @CurrentUser() user: AuthenticatedUser,
    @Headers("idempotency-key") idempotencyKey: string | undefined,
    @Body() dto: RecordContributionDto,
  ) {
    if (!idempotencyKey?.trim()) {
      throw new BadRequestException({
        code: "IDEMPOTENCY_KEY_REQUIRED",
        message: "An Idempotency-Key header is required for financial writes.",
      });
    }
    return this.contributions.record(user.userId, dto, idempotencyKey);
  }

  @Get("contributions")
  @Version("1")
  list(
    @CurrentUser() user: AuthenticatedUser,
    @OptionalIdQuery("groupId") groupId?: string,
    @OptionalIdQuery("memberId") memberId?: string,
  ) {
    return this.contributions.list(user.userId, groupId, memberId);
  }

  @Get("contributions/:id")
  @Version("1")
  get(@CurrentUser() user: AuthenticatedUser, @IdParam() id: string) {
    return this.contributions.get(user.userId, id);
  }

  @Post("contributions/:id/reverse")
  @Version("1")
  reverse(
    @CurrentUser() user: AuthenticatedUser,
    @IdParam() id: string,
    @Body() dto: ReverseContributionDto,
  ) {
    return this.contributions.reverse(user.userId, id, dto.reason);
  }

  @Get("members/:id/contributions")
  @Version("1")
  memberHistory(@CurrentUser() user: AuthenticatedUser, @IdParam() id: string) {
    return this.contributions.list(user.userId, undefined, id);
  }
}
