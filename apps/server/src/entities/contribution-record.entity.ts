import { Column, CreateDateColumn, Entity, Index, ManyToOne, PrimaryGeneratedColumn } from "typeorm";
import { Business } from "./business.entity.js";
import { ContributionDue } from "./contribution-due.entity.js";
import { Group } from "./group.entity.js";
import { User } from "./user.entity.js";

@Entity("contribution_records")
export class ContributionRecord {
  @PrimaryGeneratedColumn("uuid")
  id!: string;

  @ManyToOne(() => Business, { nullable: false, onDelete: "CASCADE" })
  business!: Business;

  @ManyToOne(() => Group, { nullable: false, onDelete: "CASCADE" })
  group!: Group;

  @ManyToOne(() => User, { nullable: false, onDelete: "CASCADE" })
  member!: User;

  @ManyToOne(() => ContributionDue, { nullable: true, onDelete: "SET NULL" })
  due!: ContributionDue | null;

  @Column({ type: "bigint" })
  amountKobo!: string;

  @Column({ length: 16 })
  paymentMethod!: "cash" | "bank_transfer" | "other";

  @Column({ type: "varchar", length: 160, nullable: true })
  @Index()
  reference!: string | null;

  @Column({ type: "text", nullable: true })
  notes!: string | null;

  @Column({ type: "text", nullable: true })
  evidenceUrl!: string | null;

  @ManyToOne(() => User, { nullable: false })
  recordedBy!: User;

  @Column({ type: "timestamp", default: () => "CURRENT_TIMESTAMP" })
  recordedAt!: Date;

  @Column({ length: 16, default: "confirmed" })
  status!: "confirmed" | "reversed";

  @CreateDateColumn()
  createdAt!: Date;
}
