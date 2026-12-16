import { IsDateString, IsIn, IsOptional, IsString, IsUUID, MaxLength, MinLength } from "class-validator";

export class CreateGroupDto {
  @IsUUID()
  businessId!: string;

  @IsString()
  @MinLength(2)
  @MaxLength(160)
  name!: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsIn(["rotational_ajo", "fixed_savings", "general_contribution", "cooperative"])
  groupType!: "rotational_ajo" | "fixed_savings" | "general_contribution" | "cooperative";

  @IsOptional()
  @IsIn(["draft", "active", "paused", "completed", "archived"])
  status?: "draft" | "active" | "paused" | "completed" | "archived";

  @IsOptional()
  @IsDateString()
  startDate?: string;

  @IsOptional()
  @IsDateString()
  endDate?: string;
}
