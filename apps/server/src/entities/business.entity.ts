import { Column, CreateDateColumn, Entity, ManyToOne, PrimaryGeneratedColumn, UpdateDateColumn } from "typeorm";
import { User } from "./user.entity.js";

@Entity("businesses")
export class Business {
  @PrimaryGeneratedColumn("uuid")
  id!: string;

  @Column({ length: 160 })
  name!: string;

  @Column({ length: 180, unique: true })
  slug!: string;

  @ManyToOne(() => User, { nullable: false, onDelete: "RESTRICT" })
  owner!: User;

  @Column({ length: 80, default: "savings_group" })
  businessType!: string;

  @Column({ type: "text", nullable: true })
  description!: string | null;

  @Column({ type: "varchar", length: 32, nullable: true })
  phone!: string | null;

  @Column({ type: "varchar", length: 254, nullable: true })
  email!: string | null;

  @Column({ length: 16, default: "active" })
  status!: "active" | "inactive";

  @CreateDateColumn()
  createdAt!: Date;

  @UpdateDateColumn()
  updatedAt!: Date;
}
