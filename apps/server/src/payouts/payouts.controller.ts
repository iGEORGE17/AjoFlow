import { BadRequestException, Body, Controller, Get, Headers, Param, Patch, Post, Query, UseGuards, Version } from "@nestjs/common";
import { JwtAuthGuard } from "../auth/jwt-auth.guard.js";
import { CurrentUser } from "../common/current-user.decorator.js";
import type { AuthenticatedUser } from "../common/current-user.decorator.js";
import { CreatePayoutScheduleDto } from "./dto/create-payout-schedule.dto.js";
import { RecordPayoutDto } from "./dto/record-payout.dto.js";
import { UpdatePayoutScheduleDto } from "./dto/update-payout-schedule.dto.js";
import { PayoutsService } from "./payouts.service.js";

@Controller({ version: "1" })
@UseGuards(JwtAuthGuard)
export class PayoutsController {
  constructor(private readonly payouts: PayoutsService) {}

  @Post("groups/:id/payout-schedules")
  @Version("1")
  create(@CurrentUser() user: AuthenticatedUser, @Param("id") id: string, @Body() dto: CreatePayoutScheduleDto) {
    return this.payouts.createSchedule(user.userId, id, dto);
  }

  @Get("groups/:id/payout-schedules")
  @Version("1")
  listSchedules(@CurrentUser() user: AuthenticatedUser, @Param("id") id: string) {
    return this.payouts.listSchedules(user.userId, id);
  }

  @Patch("payout-schedules/:id")
  @Version("1")
  update(@CurrentUser() user: AuthenticatedUser, @Param("id") id: string, @Body() dto: UpdatePayoutScheduleDto) {
    return this.payouts.updateSchedule(user.userId, id, dto);
  }

  @Post("payout-schedules/:id/record")
  @Version("1")
  record(
    @CurrentUser() user: AuthenticatedUser,
    @Param("id") id: string,
    @Headers("idempotency-key") idempotencyKey: string | undefined,
    @Body() dto: RecordPayoutDto,
  ) {
    if (!idempotencyKey?.trim()) {
      throw new BadRequestException({
        code: "IDEMPOTENCY_KEY_REQUIRED",
        message: "An Idempotency-Key header is required for financial writes.",
      });
    }
    return this.payouts.recordPayout(user.userId, id, dto, idempotencyKey);
  }

  @Get("payout-records")
  @Version("1")
  records(@CurrentUser() user: AuthenticatedUser, @Query("groupId") groupId?: string) {
    return this.payouts.listRecords(user.userId, groupId);
  }

  @Get("groups/:id/payout-summary")
  @Version("1")
  summary(@CurrentUser() user: AuthenticatedUser, @Param("id") id: string) {
    return this.payouts.summary(user.userId, id);
  }
}
