import { Column, CreateDateColumn, Entity, Index, ManyToOne, PrimaryGeneratedColumn } from "typeorm";
import { Business } from "./business.entity.js";
import { Group } from "./group.entity.js";
import { User } from "./user.entity.js";

@Entity("ledger_entries")
export class LedgerEntry {
  @PrimaryGeneratedColumn("uuid")
  id!: string;

  @ManyToOne(() => Business, { nullable: false, onDelete: "CASCADE" })
  business!: Business;

  @ManyToOne(() => Group, { nullable: false, onDelete: "CASCADE" })
  group!: Group;

  @ManyToOne(() => User, { nullable: true, onDelete: "SET NULL" })
  member!: User | null;

  @Column({ length: 32 })
  eventType!: "contribution" | "payout" | "reversal" | "adjustment" | "waiver";

  @Column({ length: 32 })
  referenceType!: string;

  @Column({ type: "uuid" })
  @Index()
  referenceId!: string;

  @Column({ type: "bigint" })
  amountKobo!: string;

  @Column({ length: 3, default: "NGN" })
  currency!: string;

  @Column({ length: 8 })
  direction!: "credit" | "debit";

  @Column({ type: "uuid", nullable: true })
  reversalOfId!: string | null;

  @ManyToOne(() => User, { nullable: false })
  createdBy!: User;

  @CreateDateColumn()
  createdAt!: Date;
}
