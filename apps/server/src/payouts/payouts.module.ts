import { Module } from "@nestjs/common";
import { TypeOrmModule } from "@nestjs/typeorm";
import { BusinessesModule } from "../businesses/businesses.module.js";
import { Group } from "../entities/group.entity.js";
import { GroupMember } from "../entities/group-member.entity.js";
import { IdempotencyKey } from "../entities/idempotency-key.entity.js";
import { LedgerEntry } from "../entities/ledger-entry.entity.js";
import { PayoutRecord } from "../entities/payout-record.entity.js";
import { PayoutSchedule } from "../entities/payout-schedule.entity.js";
import { User } from "../entities/user.entity.js";
import { PayoutsController } from "./payouts.controller.js";
import { PayoutsService } from "./payouts.service.js";

@Module({
  imports: [
    TypeOrmModule.forFeature([
      PayoutSchedule,
      PayoutRecord,
      Group,
      GroupMember,
      User,
      LedgerEntry,
      IdempotencyKey,
    ]),
    BusinessesModule,
  ],
  controllers: [PayoutsController],
  providers: [PayoutsService],
  exports: [PayoutsService],
})
export class PayoutsModule {}
