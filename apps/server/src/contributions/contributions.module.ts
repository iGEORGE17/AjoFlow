import { Module } from "@nestjs/common";
import { TypeOrmModule } from "@nestjs/typeorm";
import { BusinessesModule } from "../businesses/businesses.module.js";
import { ContributionDue } from "../entities/contribution-due.entity.js";
import { ContributionPlan } from "../entities/contribution-plan.entity.js";
import { ContributionRecord } from "../entities/contribution-record.entity.js";
import { Group } from "../entities/group.entity.js";
import { GroupMember } from "../entities/group-member.entity.js";
import { IdempotencyKey } from "../entities/idempotency-key.entity.js";
import { LedgerEntry } from "../entities/ledger-entry.entity.js";
import { User } from "../entities/user.entity.js";
import { ContributionsController } from "./contributions.controller.js";
import { ContributionsService } from "./contributions.service.js";

@Module({
  imports: [
    TypeOrmModule.forFeature([
      ContributionPlan,
      ContributionDue,
      ContributionRecord,
      Group,
      GroupMember,
      User,
      LedgerEntry,
      IdempotencyKey,
    ]),
    BusinessesModule,
  ],
  controllers: [ContributionsController],
  providers: [ContributionsService],
  exports: [ContributionsService],
})
export class ContributionsModule {}
