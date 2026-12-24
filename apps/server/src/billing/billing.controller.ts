import { Body, Controller, Get, Headers, HttpCode, Post, Req, UseGuards, Version } from "@nestjs/common";
import { JwtAuthGuard } from "../auth/jwt-auth.guard.js";
import { CurrentUser } from "../common/current-user.decorator.js";
import type { AuthenticatedUser } from "../common/current-user.decorator.js";
import { IdParam } from "../common/uuid.js";
import { BillingService } from "./billing.service.js";
import { CheckoutDto, VerifyPaymentDto } from "./dto/billing.dto.js";

@Controller({ path: "billing", version: "1" })
export class BillingController {
  constructor(private readonly billing: BillingService) {}

  @Get(":id")
  @Version("1")
  @UseGuards(JwtAuthGuard)
  summary(@CurrentUser() user: AuthenticatedUser, @IdParam() id: string) {
    return this.billing.summary(user.userId, id);
  }

  @Post("checkout")
  @Version("1")
  @HttpCode(200)
  @UseGuards(JwtAuthGuard)
  checkout(@CurrentUser() user: AuthenticatedUser, @Body() dto: CheckoutDto) {
    return this.billing.checkout(user.userId, dto);
  }

  @Post("verify")
  @Version("1")
  @HttpCode(200)
  @UseGuards(JwtAuthGuard)
  verify(@CurrentUser() user: AuthenticatedUser, @Body() dto: VerifyPaymentDto) {
    return this.billing.verify(user.userId, dto.reference);
  }

  /** Called by Paystack, not by people: authenticated by its signature. */
  @Post("paystack/webhook")
  @Version("1")
  @HttpCode(200)
  webhook(@Headers("x-paystack-signature") signature: string | undefined, @Req() request: { rawBody?: Buffer }) {
    return this.billing.webhook(signature, request.rawBody);
  }
}
