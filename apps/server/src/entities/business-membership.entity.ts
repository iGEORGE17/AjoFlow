import { Column, CreateDateColumn, Entity, Index, ManyToOne, PrimaryGeneratedColumn } from "typeorm";
import { Business } from "./business.entity.js";
import { User } from "./user.entity.js";

@Entity("business_memberships")
@Index(["business", "user"], { unique: true })
export class BusinessMembership {
  @PrimaryGeneratedColumn("uuid")
  id!: string;

  @ManyToOne(() => Business, { nullable: false, onDelete: "CASCADE" })
  business!: Business;

  @ManyToOne(() => User, { nullable: false, onDelete: "CASCADE" })
  user!: User;

  @Column({ length: 16 })
  role!: "owner" | "admin" | "staff" | "viewer";

  @Column({ length: 16, default: "active" })
  status!: "active" | "invited" | "suspended";

  @CreateDateColumn()
  createdAt!: Date;
}
