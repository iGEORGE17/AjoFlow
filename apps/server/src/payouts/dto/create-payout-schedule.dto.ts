import { IsDateString, IsInt, IsPositive, IsString, Min } from "class-validator";

export class CreatePayoutScheduleDto {
  @IsString()
  memberId!: string;

  @IsInt()
  @Min(1)
  payoutPosition!: number;

  @IsDateString()
  scheduledDate!: string;

  @IsPositive()
  @IsInt()
  expectedAmountKobo!: number;
}
