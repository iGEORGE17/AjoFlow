import { IsDateString, IsIn, IsInt, IsOptional, IsPositive, IsString } from "class-validator";

export class RecordPayoutDto {
  @IsPositive()
  @IsInt()
  amountKobo!: number;

  @IsDateString()
  paymentDate!: string;

  @IsIn(["cash", "bank_transfer", "other"])
  paymentMethod!: "cash" | "bank_transfer" | "other";

  @IsOptional()
  @IsString()
  reference?: string;

  @IsOptional()
  @IsString()
  notes?: string;
}
