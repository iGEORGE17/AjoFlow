import { Column, CreateDateColumn, Entity, ManyToOne, PrimaryGeneratedColumn } from "typeorm";
import { Group } from "./group.entity.js";

@Entity("contribution_plans")
export class ContributionPlan {
  @PrimaryGeneratedColumn("uuid")
  id!: string;

  @ManyToOne(() => Group, { nullable: false, onDelete: "CASCADE" })
  group!: Group;

  @Column({ type: "bigint" })
  amountKobo!: string;

  @Column({ length: 16, default: "monthly" })
  frequency!: "daily" | "weekly" | "biweekly" | "monthly" | "custom";

  @Column({ type: "date" })
  startDate!: string;

  @Column({ type: "integer", default: 1 })
  dueDay!: number;

  @Column({ type: "integer", default: 0 })
  gracePeriodDays!: number;

  @Column({ length: 16, default: "active" })
  status!: "active" | "paused" | "cancelled";

  @CreateDateColumn()
  createdAt!: Date;
}
