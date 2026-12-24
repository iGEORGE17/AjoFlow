import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { and, desc, eq, gt, inArray } from "drizzle-orm";
import { randomBytes } from "node:crypto";
import { type Database, InjectDb } from "../database/database.module.js";
import { supportMessages, supportTickets, users } from "../database/schema.js";
import type { CreateSupportTicketDto, SupportTopic } from "./dto/support.dto.js";

// Support requests from the Help & support page. The person who asked sees
// their own requests; AjoFlow's support team (SUPPORT_ADMIN_EMAILS) sees
// everyone's in an inbox and replies there.

/** New requests one person can open in a day, to keep the inbox usable. */
const DAILY_LIMIT = 10;

export const topicLabels: Record<SupportTopic, string> = {
  contributions: "Contributions or dues",
  payouts: "Payouts",
  billing: "Plans and billing",
  account: "Account and security",
  other: "Something else",
};

/** The support team's emails, from SUPPORT_ADMIN_EMAILS (comma separated). */
export function supportAdminEmails(config: ConfigService): Set<string> {
  return new Set(
    (config.get<string>("SUPPORT_ADMIN_EMAILS") ?? "")
      .split(",")
      .map((email) => email.trim().toLowerCase())
      .filter(Boolean),
  );
}

@Injectable()
export class SupportService {
  constructor(
    @InjectDb() private readonly db: Database,
    private readonly config: ConfigService,
  ) {}

  /** Whether the user is on the support team. */
  async isAdmin(userId: string): Promise<boolean> {
    const admins = supportAdminEmails(this.config);
    if (admins.size === 0) return false;
    const user = await this.db.query.users.findFirst({ columns: { email: true, status: true }, where: eq(users.id, userId) });
    return Boolean(user?.email && user.status === "active" && admins.has(user.email.toLowerCase()));
  }

  /** The public ways to reach support, each only if it's configured. */
  async contact(userId: string) {
    const email = this.config.get<string>("SUPPORT_EMAIL")?.trim() || null;
    const whatsapp = this.config.get<string>("SUPPORT_WHATSAPP")?.trim() || null;
    return { email, whatsapp, isSupportTeam: await this.isAdmin(userId) };
  }

  async listMine(userId: string) {
    return this.listTickets(eq(supportTickets.userId, userId));
  }

  async inbox(userId: string, status: "open" | "answered" | "resolved" | "all" = "open") {
    await this.requireAdmin(userId);
    return this.listTickets(status === "all" ? undefined : eq(supportTickets.status, status));
  }

  async create(userId: string, dto: CreateSupportTicketDto) {
    const message = dto.message.trim();
    if (message.length < 10) throw new BadRequestException({ code: "MESSAGE_TOO_SHORT", message: "Tell us a little more: at least 10 characters." });
    const recent = await this.db.$count(
      supportTickets,
      and(eq(supportTickets.userId, userId), gt(supportTickets.createdAt, new Date(Date.now() - 24 * 60 * 60 * 1000))),
    );
    if (recent >= DAILY_LIMIT) {
      throw new BadRequestException({ code: "TOO_MANY_REQUESTS", message: "You’ve sent a lot of requests today. Reply on an open one instead, and we’ll get back to you." });
    }
    // The first line, shortened, names the request in lists.
    const firstLine = message.split("\n")[0]!.trim();
    const subject = firstLine.length > 80 ? `${firstLine.slice(0, 77)}…` : firstLine;
    const ticket = await this.db.transaction(async (tx) => {
      const [created] = await tx
        .insert(supportTickets)
        .values({ reference: `SUP-${randomBytes(3).toString("hex").toUpperCase()}`, userId, topic: dto.topic, subject, status: "open" })
        .returning();
      await tx.insert(supportMessages).values({ ticketId: created!.id, authorId: userId, fromSupport: false, body: message });
      return created!;
    });
    return this.get(userId, ticket.id);
  }

  /** A request and its messages, for the person who asked or the support team. */
  async get(userId: string, ticketId: string) {
    const ticket = await this.db.query.supportTickets.findFirst({
      where: eq(supportTickets.id, ticketId),
      with: {
        user: { columns: { id: true, fullName: true, email: true, phone: true } },
        messages: {
          columns: { id: true, body: true, fromSupport: true, createdAt: true },
          with: { author: { columns: { fullName: true } } },
          orderBy: (messages, { asc }) => [asc(messages.createdAt)],
        },
      },
    });
    const admin = await this.isAdmin(userId);
    if (!ticket || (ticket.userId !== userId && !admin)) {
      throw new NotFoundException({ code: "TICKET_NOT_FOUND", message: "We couldn’t find that support request." });
    }
    const { userId: _owner, ...rest } = ticket;
    return {
      ...rest,
      topicLabel: topicLabels[ticket.topic],
      viewerIsSupport: admin && ticket.userId !== userId,
      messages: ticket.messages.map((item) => ({
        id: item.id,
        body: item.body,
        fromSupport: item.fromSupport,
        createdAt: item.createdAt,
        // The support team signs as AjoFlow Support, not by name, to the person who asked.
        authorName: item.fromSupport && !admin ? "AjoFlow Support" : item.author.fullName,
      })),
    };
  }

  /**
   * Adds a message. From the support team it marks the request answered;
   * from the person who asked it reopens it.
   */
  async reply(userId: string, ticketId: string, body: string) {
    const ticket = await this.db.query.supportTickets.findFirst({ where: eq(supportTickets.id, ticketId) });
    const admin = await this.isAdmin(userId);
    if (!ticket || (ticket.userId !== userId && !admin)) {
      throw new NotFoundException({ code: "TICKET_NOT_FOUND", message: "We couldn’t find that support request." });
    }
    const fromSupport = admin && ticket.userId !== userId;
    const now = new Date();
    await this.db.transaction(async (tx) => {
      await tx.insert(supportMessages).values({ ticketId, authorId: userId, fromSupport, body: body.trim(), createdAt: now });
      await tx
        .update(supportTickets)
        .set({ status: fromSupport ? "answered" : "open", lastMessageAt: now })
        .where(eq(supportTickets.id, ticketId));
    });
    return this.get(userId, ticketId);
  }

  async resolve(userId: string, ticketId: string) {
    const ticket = await this.db.query.supportTickets.findFirst({ where: eq(supportTickets.id, ticketId) });
    if (!ticket || (ticket.userId !== userId && !(await this.isAdmin(userId)))) {
      throw new NotFoundException({ code: "TICKET_NOT_FOUND", message: "We couldn’t find that support request." });
    }
    await this.db.update(supportTickets).set({ status: "resolved" }).where(eq(supportTickets.id, ticketId));
    return this.get(userId, ticketId);
  }

  private async requireAdmin(userId: string) {
    if (!(await this.isAdmin(userId))) {
      throw new ForbiddenException({ code: "SUPPORT_TEAM_ONLY", message: "Only AjoFlow’s support team can open the support inbox." });
    }
  }

  private async listTickets(where: ReturnType<typeof eq> | undefined) {
    const tickets = await this.db
      .select({
        id: supportTickets.id,
        reference: supportTickets.reference,
        topic: supportTickets.topic,
        subject: supportTickets.subject,
        status: supportTickets.status,
        lastMessageAt: supportTickets.lastMessageAt,
        createdAt: supportTickets.createdAt,
        requester: users.fullName,
        requesterEmail: users.email,
      })
      .from(supportTickets)
      .innerJoin(users, eq(users.id, supportTickets.userId))
      .where(where)
      .orderBy(desc(supportTickets.lastMessageAt))
      .limit(200);
    if (tickets.length === 0) return [];
    const counts = await this.db
      .select({ ticketId: supportMessages.ticketId, fromSupport: supportMessages.fromSupport })
      .from(supportMessages)
      .where(inArray(supportMessages.ticketId, tickets.map((ticket) => ticket.id)));
    return tickets.map((ticket) => ({
      ...ticket,
      topicLabel: topicLabels[ticket.topic],
      messageCount: counts.filter((row) => row.ticketId === ticket.id).length,
      replies: counts.filter((row) => row.ticketId === ticket.id && row.fromSupport).length,
    }));
  }
}
