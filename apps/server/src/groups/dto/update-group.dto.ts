import { IsDateString, IsIn, IsInt, IsOptional, IsString, Max, MaxLength, Min, MinLength } from "class-validator";

export class UpdateGroupDto {
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(160)
  name?: string;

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
