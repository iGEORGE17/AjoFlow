import { Module } from "@nestjs/common";
import { ConfigModule, ConfigService } from "@nestjs/config";
import { TypeOrmModule } from "@nestjs/typeorm";
import { AppController } from "./app.controller.js";
import { AppService } from "./app.service.js";
import { AuthModule } from "./auth/auth.module.js";
import { BusinessesModule } from "./businesses/businesses.module.js";
import { GroupsModule } from "./groups/groups.module.js";
import { ContributionsModule } from "./contributions/contributions.module.js";
import { PayoutsModule } from "./payouts/payouts.module.js";
import { RefreshToken } from "./entities/refresh-token.entity.js";
import { User } from "./entities/user.entity.js";
import { Business } from "./entities/business.entity.js";
import { BusinessMembership } from "./entities/business-membership.entity.js";
import { Group } from "./entities/group.entity.js";
import { GroupMember } from "./entities/group-member.entity.js";
import { ContributionPlan } from "./entities/contribution-plan.entity.js";
import { ContributionDue } from "./entities/contribution-due.entity.js";
import { ContributionRecord } from "./entities/contribution-record.entity.js";
import { LedgerEntry } from "./entities/ledger-entry.entity.js";
import { PayoutSchedule } from "./entities/payout-schedule.entity.js";
import { PayoutRecord } from "./entities/payout-record.entity.js";
import { IdempotencyKey } from "./entities/idempotency-key.entity.js";

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: ["../../.env", ".env"],
    }),
    TypeOrmModule.forRootAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        type: "postgres" as const,
        host: config.get<string>("DB_HOST", "localhost"),
        port: Number(config.get<string>("DB_PORT", "5432")),
        username: config.get<string>("DB_USERNAME", "ajoflow"),
        password: config.get<string>("DB_PASSWORD", "ajoflow_dev"),
        database: config.get<string>("DB_DATABASE", "ajoflow"),
        autoLoadEntities: true,
        synchronize: config.get<string>("NODE_ENV") !== "production",
        entities: [
          User,
          RefreshToken,
          Business,
          BusinessMembership,
          Group,
          GroupMember,
          ContributionPlan,
          ContributionDue,
          ContributionRecord,
          LedgerEntry,
          PayoutSchedule,
          PayoutRecord,
          IdempotencyKey,
        ],
      }),
    }),
    AuthModule,
    BusinessesModule,
    GroupsModule,
    ContributionsModule,
    PayoutsModule,
  ],
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule {}
