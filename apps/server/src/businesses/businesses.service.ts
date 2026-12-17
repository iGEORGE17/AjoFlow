import { ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import { and, desc, eq } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import {
  businessColumns,
  businessMembershipColumns,
  omit,
  userColumns,
} from "../database/columns.js";
import { type Database, InjectDb } from "../database/database.module.js";
import { businesses, businessMemberships, users } from "../database/schema.js";
import { CreateBusinessDto } from "./dto/create-business.dto.js";
import { InviteBusinessMemberDto } from "./dto/invite-member.dto.js";

@Injectable()
export class BusinessesService {
  constructor(@InjectDb() private readonly db: Database) {}

  async create(userId: string, dto: CreateBusinessDto) {
    const owner = await this.db.query.users.findFirst({
      columns: userColumns,
      where: eq(users.id, userId),
    });
    if (!owner) throw new NotFoundException({ code: "USER_NOT_FOUND", message: "User not found." });

    const business = await this.db.transaction(async (tx) => {
      const [created] = await tx
        .insert(businesses)
        .values({
          id: randomUUID(),
          name: dto.name.trim(),
          slug: this.makeSlug(dto.name),
          ownerId: owner.id,
          businessType: dto.businessType ?? "savings_group",
          description: dto.description?.trim() ?? null,
          phone: dto.phone?.trim() ?? null,
          location: dto.location?.trim() ?? null,
          email: dto.email?.trim().toLowerCase() ?? null,
          status: "active",
        })
        .returning();
      await tx.insert(businessMemberships).values({
        id: randomUUID(),
        businessId: created!.id,
        userId: owner.id,
        role: "owner",
        status: "active",
      });
      return created!;
    });
    return { ...omit(business, businessColumns), owner };
  }

  async list(userId: string) {
    const memberships = await this.db.query.businessMemberships.findMany({
      where: and(
        eq(businessMemberships.userId, userId),
        eq(businessMemberships.status, "active"),
      ),
      with: { business: { columns: businessColumns } },
      orderBy: desc(businessMemberships.createdAt),
    });
    return memberships.map((membership) => ({
      ...membership.business,
      membershipRole: membership.role,
    }));
  }

  async get(userId: string, businessId: string) {
    await this.requireMembership(userId, businessId);
    const business = await this.db.query.businesses.findFirst({
      columns: businessColumns,
      where: eq(businesses.id, businessId),
      with: { owner: { columns: userColumns } },
    });
    if (!business) throw new NotFoundException({ code: "BUSINESS_NOT_FOUND", message: "Business not found." });
    return business;
  }

  async update(userId: string, businessId: string, dto: Partial<CreateBusinessDto>) {
    await this.requireRole(userId, businessId, ["owner", "admin"]);
    const [business] = await this.db
      .update(businesses)
      .set({
        ...(dto.name !== undefined && { name: dto.name.trim() }),
        ...(dto.businessType !== undefined && { businessType: dto.businessType }),
        ...(dto.description !== undefined && { description: dto.description }),
        ...(dto.phone !== undefined && { phone: dto.phone }),
        ...(dto.location !== undefined && { location: dto.location }),
        ...(dto.email !== undefined && { email: dto.email }),
      })
      .where(eq(businesses.id, businessId))
      .returning();
    if (!business) throw new NotFoundException({ code: "BUSINESS_NOT_FOUND", message: "Business not found." });
    return omit(business, businessColumns);
  }

  async listMembers(userId: string, businessId: string) {
    await this.requireMembership(userId, businessId);
    return this.db.query.businessMemberships.findMany({
      columns: businessMembershipColumns,
      where: eq(businessMemberships.businessId, businessId),
      with: { user: { columns: userColumns } },
      orderBy: desc(businessMemberships.createdAt),
    });
  }

  async inviteMember(userId: string, businessId: string, dto: InviteBusinessMemberDto) {
    await this.requireRole(userId, businessId, ["owner", "admin"]);
    const business = await this.db.query.businesses.findFirst({
      columns: businessColumns,
      where: eq(businesses.id, businessId),
    });
    const member = await this.db.query.users.findFirst({
      columns: userColumns,
      where: eq(users.id, dto.userId),
    });
    if (!business) throw new NotFoundException({ code: "BUSINESS_NOT_FOUND", message: "Business not found." });
    if (!member) throw new NotFoundException({ code: "USER_NOT_FOUND", message: "User not found." });
    const existing = await this.db.query.businessMemberships.findFirst({
      columns: businessMembershipColumns,
      where: and(
        eq(businessMemberships.businessId, businessId),
        eq(businessMemberships.userId, dto.userId),
      ),
    });
    if (existing) return existing;
    const [membership] = await this.db
      .insert(businessMemberships)
      .values({
        id: randomUUID(),
        businessId,
        userId: member.id,
        role: dto.role,
        status: "active",
      })
      .returning();
    return { ...omit(membership!, businessMembershipColumns), business, user: member };
  }

  async requireMembership(userId: string, businessId: string) {
    const membership = await this.db.query.businessMemberships.findFirst({
      where: and(
        eq(businessMemberships.businessId, businessId),
        eq(businessMemberships.userId, userId),
        eq(businessMemberships.status, "active"),
      ),
    });
    if (!membership) {
      throw new ForbiddenException({
        code: "BUSINESS_ACCESS_DENIED",
        message: "You do not have access to this business.",
      });
    }
    return membership;
  }

  async hasActiveMembership(userId: string, businessId: string): Promise<boolean> {
    const membership = await this.db.query.businessMemberships.findFirst({
      columns: { id: true },
      where: and(
        eq(businessMemberships.businessId, businessId),
        eq(businessMemberships.userId, userId),
        eq(businessMemberships.status, "active"),
      ),
    });
    return membership !== undefined;
  }

  async requireRole(userId: string, businessId: string, roles: string[]) {
    const membership = await this.requireMembership(userId, businessId);
    if (!roles.includes(membership.role)) {
      throw new ForbiddenException({
        code: "INSUFFICIENT_PERMISSION",
        message: "Your role does not permit this action.",
      });
    }
    return membership;
  }

  private makeSlug(name: string): string {
    const base = name
      .toLowerCase()
      .normalize("NFKD")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "");
    return `${base}-${randomUUID().slice(0, 8)}`;
  }
}
