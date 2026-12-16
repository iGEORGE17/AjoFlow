import { IsIn, IsOptional, IsUUID } from "class-validator";

export class AddGroupMemberDto {
  @IsUUID()
  userId!: string;

  @IsOptional()
  @IsIn(["member", "organizer"])
  role?: "member" | "organizer";
}
