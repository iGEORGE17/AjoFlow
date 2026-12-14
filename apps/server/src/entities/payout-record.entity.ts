import { Column, CreateDateColumn, Entity, ManyToOne, PrimaryGeneratedColumn } from "typeorm";
import { PayoutSchedule } from "./payout-schedule.entity.js";
import { User } from "./user.entity.js";

@Entity("payout_records")
export class PayoutRecord {
  @PrimaryGeneratedColumn("uuid")
  id!: string;

  @ManyToOne(() => PayoutSchedule, { nullable: false, onDelete: "CASCADE" })
  schedule!: PayoutSchedule;

  @Column({ type: "bigint" })
  amountKobo!: string;

  @Column({ type: "date" })
  paymentDate!: string;

  @Column({ length: 16 })
  paymentMethod!: "cash" | "bank_transfer" | "other";

  @Column({ type: "varchar", length: 160, nullable: true })
  reference!: string | null;

  @Column({ type: "text", nullable: true })
  notes!: string | null;

  @ManyToOne(() => User, { nullable: false })
  recordedBy!: User;

  @Column({ length: 16, default: "recorded" })
  status!: "recorded";

  @CreateDateColumn()
  createdAt!: Date;
}
