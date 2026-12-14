import { Column, CreateDateColumn, Entity, ManyToOne, PrimaryGeneratedColumn, UpdateDateColumn } from "typeorm";
import { Business } from "./business.entity.js";
import { User } from "./user.entity.js";

@Entity("groups")
export class Group {
  @PrimaryGeneratedColumn("uuid")
  id!: string;

  @ManyToOne(() => Business, { nullable: false, onDelete: "CASCADE" })
  business!: Business;

  @Column({ length: 160 })
  name!: string;

  @Column({ type: "text", nullable: true })
  description!: string | null;

  @Column({ length: 32, default: "general_contribution" })
  groupType!: "rotational_ajo" | "fixed_savings" | "general_contribution" | "cooperative";

  @Column({ length: 3, default: "NGN" })
  currency!: string;

  @Column({ length: 16, default: "draft" })
  status!: "draft" | "active" | "paused" | "completed" | "archived";

  @Column({ type: "date", nullable: true })
  startDate!: string | null;

  @Column({ type: "date", nullable: true })
  endDate!: string | null;

  @ManyToOne(() => User, { nullable: false })
  createdBy!: User;

  @CreateDateColumn()
  createdAt!: Date;

  @UpdateDateColumn()
  updatedAt!: Date;
}
