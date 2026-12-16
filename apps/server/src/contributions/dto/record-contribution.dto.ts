import { IsDateString, IsIn, IsInt, IsOptional, IsPositive, IsString, IsUUID } from "class-validator";

export class RecordContributionDto {
  @IsUUID()
  groupId!: string;

  @IsUUID()
  memberId!: string;

  @IsOptional()
  @IsUUID()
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
  @IsDateString()
  recordedAt?: string;
}
