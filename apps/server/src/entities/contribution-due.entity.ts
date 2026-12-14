import { Column, CreateDateColumn, Entity, Index, ManyToOne, PrimaryGeneratedColumn } from "typeorm";
import { ContributionPlan } from "./contribution-plan.entity.js";
import { Group } from "./group.entity.js";
import { User } from "./user.entity.js";

@Entity("contribution_dues")
@Index(["plan", "member", "periodStart"], { unique: true })
export class ContributionDue {
  @PrimaryGeneratedColumn("uuid")
  id!: string;

  @ManyToOne(() => Group, { nullable: false, onDelete: "CASCADE" })
  group!: Group;

  @ManyToOne(() => ContributionPlan, { nullable: false, onDelete: "CASCADE" })
  plan!: ContributionPlan;

  @ManyToOne(() => User, { nullable: false, onDelete: "CASCADE" })
  member!: User;

  @Column({ type: "date" })
  periodStart!: string;

  @Column({ type: "date" })
  dueDate!: string;

  @Column({ type: "bigint" })
  expectedAmountKobo!: string;

  @Column({ length: 16, default: "pending" })
  status!: "pending" | "partially_paid" | "paid" | "overdue" | "waived" | "cancelled";

  @CreateDateColumn()
  createdAt!: Date;
}
