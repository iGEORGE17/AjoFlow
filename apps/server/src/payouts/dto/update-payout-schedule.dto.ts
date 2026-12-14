import { IsDateString, IsIn, IsInt, IsOptional, IsPositive, Min } from "class-validator";

export class UpdatePayoutScheduleDto {
  @IsOptional()
  @IsInt()
  @Min(1)
  payoutPosition?: number;

  @IsOptional()
  @IsDateString()
  scheduledDate?: string;

  @IsOptional()
  @IsPositive()
  @IsInt()
  expectedAmountKobo?: number;

  @IsOptional()
  @IsIn(["scheduled", "due", "paid", "delayed", "cancelled"])
  status?: "scheduled" | "due" | "paid" | "delayed" | "cancelled";
}
