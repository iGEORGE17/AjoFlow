import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn, UpdateDateColumn } from "typeorm";

@Entity("users")
export class User {
  @PrimaryGeneratedColumn("uuid")
  id!: string;

  @Column({ length: 160 })
  fullName!: string;

  @Column({ type: "varchar", length: 254, unique: true, nullable: true })
  email!: string | null;

  @Column({ type: "varchar", length: 32, unique: true, nullable: true })
  phone!: string | null;

  @Column({ type: "text" })
  passwordHash!: string;

  @Column({ length: 16, default: "active" })
  status!: "active" | "inactive" | "suspended";

  @Column({ type: "timestamp", nullable: true })
  emailVerifiedAt!: Date | null;

  @Column({ type: "timestamp", nullable: true })
  phoneVerifiedAt!: Date | null;

  @CreateDateColumn()
  createdAt!: Date;

  @UpdateDateColumn()
  updatedAt!: Date;
}
