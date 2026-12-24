import { IsIn, IsOptional, IsString, MaxLength, MinLength } from "class-validator";

export const SUPPORT_TOPICS = ["contributions", "payouts", "billing", "account", "other"] as const;
export type SupportTopic = (typeof SUPPORT_TOPICS)[number];

export class CreateSupportTicketDto {
  @IsIn(SUPPORT_TOPICS)
  topic!: SupportTopic;

  @IsString()
  @MinLength(10, { message: "Tell us a little more: at least 10 characters." })
  @MaxLength(4000)
  message!: string;
}

export class SupportReplyDto {
  @IsString()
  @MinLength(2)
  @MaxLength(4000)
  body!: string;
}

export class SupportInboxQueryDto {
  @IsOptional()
  @IsIn(["open", "answered", "resolved", "all"])
  status?: "open" | "answered" | "resolved" | "all";
}
