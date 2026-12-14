import { IsDateString, IsIn, IsInt, IsOptional, IsPositive, Min } from "class-validator";

export class CreateContributionPlanDto {
  @IsPositive()
  @IsInt()
  amountKobo!: number;

  @IsIn(["daily", "weekly", "biweekly", "monthly", "custom"])
  frequency!: "daily" | "weekly" | "biweekly" | "monthly" | "custom";

  @IsDateString()
  startDate!: string;

  @IsInt()
  @Min(1)
  dueDay!: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  gracePeriodDays?: number;
}
