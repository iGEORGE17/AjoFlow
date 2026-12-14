import { Column, CreateDateColumn, Entity, Index, ManyToOne, PrimaryGeneratedColumn } from "typeorm";
import { Group } from "./group.entity.js";
import { User } from "./user.entity.js";

@Entity("group_members")
@Index(["group", "user"], { unique: true })
export class GroupMember {
  @PrimaryGeneratedColumn("uuid")
  id!: string;

  @ManyToOne(() => Group, { nullable: false, onDelete: "CASCADE" })
  group!: Group;

  @ManyToOne(() => User, { nullable: false, onDelete: "CASCADE" })
  user!: User;

  @Column({ length: 16, default: "member" })
  role!: "member" | "organizer";

  @Column({ length: 16, default: "active" })
  status!: "invited" | "active" | "suspended" | "left" | "removed";

  @CreateDateColumn()
  joinedAt!: Date;
}
