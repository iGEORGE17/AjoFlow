import { Module } from "@nestjs/common";
import { BusinessesModule } from "../businesses/businesses.module.js";
import { BillingController } from "./billing.controller.js";
import { BillingService } from "./billing.service.js";

@Module({
  imports: [BusinessesModule],
  controllers: [BillingController],
  providers: [BillingService],
})
export class BillingModule {}
