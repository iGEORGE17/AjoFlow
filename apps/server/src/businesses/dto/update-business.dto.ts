import { IsEmail, IsIn, IsOptional, IsString, Matches, MaxLength, MinLength, ValidateIf } from "class-validator";

/**
 * Changes to a business profile. A named class (not Partial<CreateBusinessDto>,
 * which the validation pipe can't see) so every field is validated. Empty
 * strings clear the optional fields.
 */
export class UpdateBusinessDto {
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(160)
  name?: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  businessType?: string;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  description?: string;

  @IsOptional()
  @ValidateIf((dto: UpdateBusinessDto) => dto.phone !== "")
  @Matches(/^\+?[0-9]{10,15}$/, { message: "Phone number must be 10 to 15 digits, optionally starting with +." })
  phone?: string;

  @IsOptional()
  @IsString()
  @MaxLength(160)
  location?: string;

  @IsOptional()
  @ValidateIf((dto: UpdateBusinessDto) => dto.email !== "")
  @IsEmail()
  email?: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  settlementBankName?: string;

  /** A 10-digit NUBAN account number. */
  @IsOptional()
  @Matches(/^(\d{10})?$/, { message: "Account number must be 10 digits." })
  settlementAccountNumber?: string;

  @IsOptional()
  @IsString()
  @MaxLength(160)
  settlementAccountName?: string;
}

export class InviteBusinessMemberByIdentifierDto {
  /** The person's AjoFlow email or phone number. */
  @IsString()
  @MinLength(3)
  @MaxLength(254)
  identifier!: string;

  @IsIn(["admin", "staff", "viewer"])
  role!: "admin" | "staff" | "viewer";
}

export class UpdateBusinessMemberDto {
  @IsOptional()
  @IsIn(["admin", "staff", "viewer"])
  role?: "admin" | "staff" | "viewer";

  @IsOptional()
  @IsIn(["active", "suspended"])
  status?: "active" | "suspended";
}
