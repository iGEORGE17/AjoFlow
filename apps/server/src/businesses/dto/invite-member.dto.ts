import { IsIn, IsString } from "class-validator";

export class InviteBusinessMemberDto {
  @IsString()
  userId!: string;

  @IsIn(["admin", "staff", "viewer"])
  role!: "admin" | "staff" | "viewer";
}
