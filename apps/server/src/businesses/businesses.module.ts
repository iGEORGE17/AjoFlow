import { Module } from "@nestjs/common";
import { TypeOrmModule } from "@nestjs/typeorm";
import { Business } from "../entities/business.entity.js";
import { BusinessMembership } from "../entities/business-membership.entity.js";
import { User } from "../entities/user.entity.js";
import { BusinessesController } from "./businesses.controller.js";
import { BusinessesService } from "./businesses.service.js";

@Module({
  imports: [TypeOrmModule.forFeature([Business, BusinessMembership, User])],
  controllers: [BusinessesController],
  providers: [BusinessesService],
  exports: [BusinessesService],
})
export class BusinessesModule {}