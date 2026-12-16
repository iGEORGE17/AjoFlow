import { IsIn, IsUUID } from "class-validator";

export class InviteBusinessMemberDto {
  @IsUUID()
  userId!: string;

  @IsIn(["admin", "staff", "viewer"])
  role!: "admin" | "staff" | "viewer";
}
