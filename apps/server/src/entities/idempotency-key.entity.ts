import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn } from "typeorm";

@Entity("idempotency_keys")
@Index(["scope", "key"], { unique: true })
export class IdempotencyKey {
  @PrimaryGeneratedColumn("uuid")
  id!: string;

  @Column({ length: 128 })
  scope!: string;

  @Column({ length: 128 })
  key!: string;

  @Column({ length: 32 })
  resourceType!: string;

  @Column({ type: "uuid" })
  resourceId!: string;

  @Column({ type: "jsonb", nullable: true })
  response!: unknown;

  @CreateDateColumn()
  createdAt!: Date;
}
