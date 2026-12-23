import { IsInt, IsOptional, IsPositive, Max, Min } from "class-validator";

/** The parts of a plan that can change once members are paying into it. */
export class UpdateContributionPlanDto {
  @IsOptional()
  @IsPositive()
  @IsInt()
  amountKobo?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(60)
  gracePeriodDays?: number;
}
