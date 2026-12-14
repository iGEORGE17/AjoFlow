import { IsIn, IsOptional, IsString } from "class-validator";

export class AddGroupMemberDto {
  @IsString()
  userId!: string;

  @IsOptional()
  @IsIn(["member", "organizer"])
  role?: "member" | "organizer";
}
