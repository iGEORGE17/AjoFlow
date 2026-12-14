import { IsIn, IsInt, IsOptional, IsPositive, IsString } from "class-validator";

export class RecordContributionDto {
  @IsString()
  groupId!: string;

  @IsString()
  memberId!: string;

  @IsOptional()
  @IsString()
  dueId?: string;

  @IsPositive()
  @IsInt()
  amountKobo!: number;

  @IsIn(["cash", "bank_transfer", "other"])
  paymentMethod!: "cash" | "bank_transfer" | "other";

  @IsOptional()
  @IsString()
  reference?: string;

  @IsOptional()
  @IsString()
  notes?: string;

  @IsOptional()
  @IsString()
  evidenceUrl?: string;

  @IsOptional()
  @IsString()
  recordedAt?: string;
}
