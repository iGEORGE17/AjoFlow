import { IsEmail, IsOptional, IsString, Matches, MaxLength, MinLength, ValidateIf } from "class-validator";

/** Changes to the signed-in user's own profile. Empty email or phone clears it. */
export class UpdateProfileDto {
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(160)
  fullName?: string;

  @IsOptional()
  @ValidateIf((dto: UpdateProfileDto) => dto.email !== "")
  @IsEmail()
  email?: string;

  @IsOptional()
  @ValidateIf((dto: UpdateProfileDto) => dto.phone !== "")
  @Matches(/^\+?[0-9]{10,15}$/, { message: "Phone number must be 10 to 15 digits, optionally starting with +." })
  phone?: string;
}

export class ChangePasswordDto {
  @IsString()
  currentPassword!: string;

  @IsString()
  @MinLength(8)
  @MaxLength(200)
  newPassword!: string;

  /** The current session's refresh token (added by the web proxy), kept signed in. */
  @IsOptional()
  @IsString()
  refreshToken?: string;
}

/** Identifies the current session; the web proxy adds it from its cookie. */
export class CurrentSessionDto {
  @IsOptional()
  @IsString()
  refreshToken?: string;
}

export class DeactivateAccountDto {
  @IsString()
  password!: string;

  @IsOptional()
  @IsString()
  refreshToken?: string;
}

export class ForgotPasswordDto {
  /** The email (or phone) the person signs in with. */
  @IsString()
  @MinLength(3)
  @MaxLength(254)
  identifier!: string;
}

export class ResetPasswordDto {
  @Matches(/^[a-f0-9]{64}$/, { message: "That reset link isn’t valid." })
  token!: string;

  @IsString()
  @MinLength(8)
  @MaxLength(200)
  newPassword!: string;
}
