import { IsDateString, IsIn, IsInt, IsOptional, IsString, IsUUID, Max, MaxLength, Min, MinLength } from "class-validator";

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

  @IsOptional()
  @IsInt()
  @Min(2)
  @Max(500)
  maxMembers?: number;

  @IsOptional()
  @IsIn(["cash", "bank_transfer", "both"])
  paymentMethod?: "cash" | "bank_transfer" | "both";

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
