import { Module } from "@nestjs/common";
import { ConfigModule } from "@nestjs/config";
import { AppController } from "./app.controller.js";
import { AppService } from "./app.service.js";
import { DatabaseModule } from "./database/database.module.js";
import { AuthModule } from "./auth/auth.module.js";
import { BusinessesModule } from "./businesses/businesses.module.js";
import { GroupsModule } from "./groups/groups.module.js";
import { ContributionsModule } from "./contributions/contributions.module.js";
import { PayoutsModule } from "./payouts/payouts.module.js";
import { NotificationsModule } from "./notifications/notifications.module.js";
import { BillingModule } from "./billing/billing.module.js";
import { SupportModule } from "./support/support.module.js";

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      // The monorepo shares one .env file at the repo root.
      envFilePath: "../../.env",
    }),
    DatabaseModule,
    AuthModule,
    BusinessesModule,
    GroupsModule,
    ContributionsModule,
    PayoutsModule,
    NotificationsModule,
    BillingModule,
    SupportModule,
  ],
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule {}
