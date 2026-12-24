import { IsIn, IsString, IsUrl, IsUUID, Matches } from "class-validator";

export class CheckoutDto {
  @IsUUID()
  businessId!: string;

  @IsIn(["professional", "business"])
  plan!: "professional" | "business";

  /** Where Paystack sends the organizer back to; the Subscription page. */
  @IsUrl({ require_tld: false, protocols: ["http", "https"], require_protocol: true })
  returnUrl!: string;
}

export class VerifyPaymentDto {
  @IsString()
  @Matches(/^AJF-SUB-[A-F0-9]{16}$/, { message: "That isn't an AjoFlow payment reference." })
  reference!: string;
}
