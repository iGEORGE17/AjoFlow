import { Module } from "@nestjs/common";
import { TypeOrmModule } from "@nestjs/typeorm";
import { BusinessesModule } from "../businesses/businesses.module.js";
import { Business } from "../entities/business.entity.js";
import { Group } from "../entities/group.entity.js";
import { GroupMember } from "../entities/group-member.entity.js";
import { User } from "../entities/user.entity.js";
import { ContributionDue } from "../entities/contribution-due.entity.js";
import { ContributionRecord } from "../entities/contribution-record.entity.js";
import { PayoutSchedule } from "../entities/payout-schedule.entity.js";
import { GroupsController } from "./groups.controller.js";
import { GroupsService } from "./groups.service.js";

@Module({
  imports: [
    TypeOrmModule.forFeature([
      Group,
      GroupMember,
      Business,
      User,
      ContributionDue,
      ContributionRecord,
      PayoutSchedule,
    ]),
    BusinessesModule,
  ],
  controllers: [GroupsController],
  providers: [GroupsService],
  exports: [GroupsService],
})
export class GroupsModule {}
