import { IsDateString, IsInt, IsPositive, IsUUID, Min } from "class-validator";

export class CreatePayoutScheduleDto {
  @IsUUID()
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
