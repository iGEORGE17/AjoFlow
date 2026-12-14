import { ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { randomUUID } from "node:crypto";
import { Repository } from "typeorm";
import { Business } from "../entities/business.entity.js";
import { BusinessMembership } from "../entities/business-membership.entity.js";
import { User } from "../entities/user.entity.js";
import { CreateBusinessDto } from "./dto/create-business.dto.js";
import { InviteBusinessMemberDto } from "./dto/invite-member.dto.js";

@Injectable()
export class BusinessesService {
  constructor(
    @InjectRepository(Business) private readonly businesses: Repository<Business>,
    @InjectRepository(BusinessMembership) private readonly memberships: Repository<BusinessMembership>,
    @InjectRepository(User) private readonly users: Repository<User>,
  ) {}

  async create(userId: string, dto: CreateBusinessDto) {
    const owner = await this.users.findOneByOrFail({ id: userId }).catch(() => {
      throw new NotFoundException({ code: "USER_NOT_FOUND", message: "User not found." });
    });
    const slug = this.makeSlug(dto.name);
    const business = await this.businesses.save(
      this.businesses.create({
        id: randomUUID(),
        name: dto.name.trim(),
        slug,
        owner,
        businessType: dto.businessType ?? "savings_group",
        description: dto.description?.trim() ?? null,
        phone: dto.phone?.trim() ?? null,
        email: dto.email?.trim().toLowerCase() ?? null,
        status: "active",
      }),
    );
    await this.memberships.save(
      this.memberships.create({
        id: randomUUID(),
        business,
        user: owner,
        role: "owner",
        status: "active",
      }),
    );
    return business;
  }

  async list(userId: string) {
    const memberships = await this.memberships.find({
      where: { user: { id: userId }, status: "active" },
      relations: { business: true },
      order: { createdAt: "DESC" },
    });
    return memberships.map((membership) => ({
      ...membership.business,
      membershipRole: membership.role,
    }));
  }

  async get(userId: string, businessId: string) {
    await this.requireMembership(userId, businessId);
    const business = await this.businesses.findOne({
      where: { id: businessId },
      relations: { owner: true },
    });
    if (!business) throw new NotFoundException({ code: "BUSINESS_NOT_FOUND", message: "Business not found." });
    return business;
  }

  async update(userId: string, businessId: string, dto: Partial<CreateBusinessDto>) {
    await this.requireRole(userId, businessId, ["owner", "admin"]);
    const business = await this.businesses.findOneBy({ id: businessId });
    if (!business) throw new NotFoundException({ code: "BUSINESS_NOT_FOUND", message: "Business not found." });
    if (dto.name !== undefined) business.name = dto.name.trim();
    if (dto.businessType !== undefined) business.businessType = dto.businessType;
    if (dto.description !== undefined) business.description = dto.description;
    if (dto.phone !== undefined) business.phone = dto.phone;
    if (dto.email !== undefined) business.email = dto.email;
    return this.businesses.save(business);
  }

  async listMembers(userId: string, businessId: string) {
    await this.requireMembership(userId, businessId);
    return this.memberships.find({
      where: { business: { id: businessId } },
      relations: { user: true },
      order: { createdAt: "DESC" },
    });
  }

  async inviteMember(userId: string, businessId: string, dto: InviteBusinessMemberDto) {
    await this.requireRole(userId, businessId, ["owner", "admin"]);
    const business = await this.businesses.findOneBy({ id: businessId });
    const member = await this.users.findOneBy({ id: dto.userId });
    if (!business) throw new NotFoundException({ code: "BUSINESS_NOT_FOUND", message: "Business not found." });
    if (!member) throw new NotFoundException({ code: "USER_NOT_FOUND", message: "User not found." });
    const existing = await this.memberships.findOne({
      where: { business: { id: businessId }, user: { id: dto.userId } },
    });
    if (existing) return existing;
    return this.memberships.save(
      this.memberships.create({
        id: randomUUID(),
        business,
        user: member,
        role: dto.role,
        status: "active",
      }),
    );
  }

  async requireMembership(userId: string, businessId: string) {
    const membership = await this.memberships.findOne({
      where: { business: { id: businessId }, user: { id: userId }, status: "active" },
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
    const membership = await this.memberships.findOne({
      where: { business: { id: businessId }, user: { id: userId }, status: "active" },
      select: { id: true },
    });
    return membership !== null;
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
