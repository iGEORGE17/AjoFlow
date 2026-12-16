import { Module } from "@nestjs/common";
import { BusinessesModule } from "../businesses/businesses.module.js";
import { ContributionsController } from "./contributions.controller.js";
import { ContributionsService } from "./contributions.service.js";

@Module({
  imports: [BusinessesModule],
  controllers: [ContributionsController],
  providers: [ContributionsService],
  exports: [ContributionsService],
})
export class ContributionsModule {}
