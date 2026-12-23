import { ConflictException, ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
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
import type { InviteBusinessMemberByIdentifierDto, UpdateBusinessDto, UpdateBusinessMemberDto } from "./dto/update-business.dto.js";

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

  async update(userId: string, businessId: string, dto: UpdateBusinessDto) {
    await this.requireRole(userId, businessId, ["owner", "admin"]);
    const text = (value: string | undefined) => (value === undefined ? undefined : value.trim() || null);
    const changes = {
      name: dto.name?.trim(),
      businessType: dto.businessType?.trim() || undefined,
      description: text(dto.description),
      phone: text(dto.phone),
      location: text(dto.location),
      email: dto.email === undefined ? undefined : dto.email.trim().toLowerCase() || null,
      settlementBankName: text(dto.settlementBankName),
      settlementAccountNumber: text(dto.settlementAccountNumber),
      settlementAccountName: text(dto.settlementAccountName),
    };
    const [business] = await this.db
      .update(businesses)
      .set(Object.fromEntries(Object.entries(changes).filter(([, value]) => value !== undefined)))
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

  /**
   * Adds a person to the business's staff by the email or phone they sign in
   * with. Someone suspended earlier is reinstated with the new role.
   */
  async addStaff(userId: string, businessId: string, dto: InviteBusinessMemberByIdentifierDto) {
    await this.requireRole(userId, businessId, ["owner", "admin"]);
    const identifier = dto.identifier.trim();
    const person = await this.db.query.users.findFirst({
      columns: userColumns,
      where: identifier.includes("@") ? eq(users.email, identifier.toLowerCase()) : eq(users.phone, identifier),
    });
    if (!person || person.status !== "active") {
      throw new NotFoundException({
        code: "USER_NOT_FOUND",
        message: "No AjoFlow account uses that email or phone number. Ask them to sign up first, then add them.",
      });
    }
    const existing = await this.db.query.businessMemberships.findFirst({
      where: and(eq(businessMemberships.businessId, businessId), eq(businessMemberships.userId, person.id)),
    });
    if (existing?.status === "active") {
      throw new ConflictException({ code: "ALREADY_STAFF", message: `${person.fullName} already has access to this business.` });
    }
    const [membership] = existing
      ? await this.db
          .update(businessMemberships)
          .set({ role: dto.role, status: "active" })
          .where(eq(businessMemberships.id, existing.id))
          .returning()
      : await this.db
          .insert(businessMemberships)
          .values({ id: randomUUID(), businessId, userId: person.id, role: dto.role, status: "active" })
          .returning();
    return { ...omit(membership!, businessMembershipColumns), user: person };
  }

  /** Changes a staff member's role or suspends their access. The owner can't be changed. */
  async updateStaff(userId: string, businessId: string, membershipId: string, dto: UpdateBusinessMemberDto) {
    const actor = await this.requireRole(userId, businessId, ["owner", "admin"]);
    const target = await this.db.query.businessMemberships.findFirst({
      where: and(eq(businessMemberships.id, membershipId), eq(businessMemberships.businessId, businessId)),
    });
    if (!target) throw new NotFoundException({ code: "MEMBERSHIP_NOT_FOUND", message: "Staff member not found." });
    if (target.role === "owner") {
      throw new ForbiddenException({ code: "OWNER_LOCKED", message: "The business owner’s access can’t be changed." });
    }
    if (target.id === actor.id) {
      throw new ForbiddenException({ code: "CANNOT_CHANGE_SELF", message: "Ask another owner or admin to change your own access." });
    }
    const [membership] = await this.db
      .update(businessMemberships)
      .set({
        ...(dto.role !== undefined && { role: dto.role }),
        ...(dto.status !== undefined && { status: dto.status }),
      })
      .where(eq(businessMemberships.id, target.id))
      .returning();
    return omit(membership!, businessMembershipColumns);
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
