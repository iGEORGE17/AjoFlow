import { Column, CreateDateColumn, Entity, ManyToOne, PrimaryGeneratedColumn } from "typeorm";
import { Group } from "./group.entity.js";
import { User } from "./user.entity.js";

@Entity("payout_schedules")
export class PayoutSchedule {
  @PrimaryGeneratedColumn("uuid")
  id!: string;

  @ManyToOne(() => Group, { nullable: false, onDelete: "CASCADE" })
  group!: Group;

  @ManyToOne(() => User, { nullable: false, onDelete: "CASCADE" })
  member!: User;

  @Column({ type: "integer" })
  payoutPosition!: number;

  @Column({ type: "date" })
  scheduledDate!: string;

  @Column({ type: "bigint" })
  expectedAmountKobo!: string;

  @Column({ length: 16, default: "scheduled" })
  status!: "scheduled" | "due" | "paid" | "delayed" | "cancelled";

  @CreateDateColumn()
  createdAt!: Date;
}
