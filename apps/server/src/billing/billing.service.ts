import {
  BadGatewayException,
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
  UnauthorizedException,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { BusinessesService } from "../businesses/businesses.service.js";
import { type Database, InjectDb } from "../database/database.module.js";
import { businesses, groupMembers, groups, subscriptionPayments, users } from "../database/schema.js";
import type { CheckoutDto } from "./dto/billing.dto.js";
import { effectivePlan, type PaidPlanId, PLAN_ORDER, PLANS, RUNNING_STATUSES } from "./plans.js";

// Paid plans through Paystack. Checkout creates a pending payment and sends
// the organizer to Paystack. The plan is switched on only once Paystack
// confirms the charge, either when the organizer returns (verify) or through
// Paystack's signed webhook, whichever comes first; a payment is applied
// once. Each paid month starts when the current one of the same plan ends.
//
// Without PAYSTACK_SECRET_KEY billing is switched off: the page says so and
// checkout is refused.

interface PaystackCharge {
  status: string;
  amount: number;
  currency: string;
}

const addMonth = (date: Date) => {
  const next = new Date(date);
  next.setUTCMonth(next.getUTCMonth() + 1);
  return next;
};

@Injectable()
export class BillingService {
  constructor(
    @InjectDb() private readonly db: Database,
    private readonly businessPolicy: BusinessesService,
    private readonly config: ConfigService,
  ) {}

  private get secretKey(): string | null {
    return this.config.get<string>("PAYSTACK_SECRET_KEY")?.trim() || null;
  }

  private get apiUrl(): string {
    return (this.config.get<string>("PAYSTACK_API_URL")?.trim() || "https://api.paystack.co").replace(/\/$/, "");
  }

  /** The business's plan, usage against its limits, and its payments. */
  async summary(userId: string, businessId: string) {
    const membership = await this.businessPolicy.requireMembership(userId, businessId);
    const business = await this.db.query.businesses.findFirst({
      columns: { id: true, name: true, plan: true, planExpiresAt: true },
      where: eq(businesses.id, businessId),
    });
    if (!business) throw new NotFoundException({ code: "BUSINESS_NOT_FOUND", message: "Business not found." });
    const plan = effectivePlan(business);
    const canManage = membership.role === "owner" || membership.role === "admin";

    const running = await this.db
      .select({ id: groups.id, name: groups.name })
      .from(groups)
      .where(and(eq(groups.businessId, businessId), inArray(groups.status, [...RUNNING_STATUSES])));
    const sizes = running.length
      ? await this.db
          .select({ groupId: groupMembers.groupId, members: sql<number>`count(*)::int` })
          .from(groupMembers)
          .where(and(inArray(groupMembers.groupId, running.map((group) => group.id)), eq(groupMembers.status, "active")))
          .groupBy(groupMembers.groupId)
      : [];
    const largest = sizes.reduce((max, row) => Math.max(max, row.members), 0);

    const payments = canManage
      ? await this.db
          .select({
            id: subscriptionPayments.id,
            plan: subscriptionPayments.plan,
            amountKobo: subscriptionPayments.amountKobo,
            reference: subscriptionPayments.reference,
            status: subscriptionPayments.status,
            periodStart: subscriptionPayments.periodStart,
            periodEnd: subscriptionPayments.periodEnd,
            paidAt: subscriptionPayments.paidAt,
            createdAt: subscriptionPayments.createdAt,
          })
          .from(subscriptionPayments)
          // Checkouts nobody finished are noise; show payments and failures.
          .where(and(eq(subscriptionPayments.businessId, businessId), inArray(subscriptionPayments.status, ["paid", "failed"])))
          .orderBy(desc(subscriptionPayments.createdAt))
      : [];

    return {
      business: { id: business.id, name: business.name },
      plan: plan.id,
      /** When the paid plan ends; null on Starter. */
      planExpiresAt: plan.id === "starter" ? null : business.planExpiresAt,
      /** A paid plan that ran out, so the business is back on Starter. */
      lapsedPlan: plan.id === "starter" && business.plan !== "starter" ? business.plan : null,
      plans: PLAN_ORDER.map((id) => PLANS[id]),
      usage: { runningCircles: running.length, largestCircleMembers: largest },
      billingEnabled: this.secretKey !== null,
      canManage,
      payments,
    };
  }

  /** Starts a Paystack checkout for a month of a paid plan. */
  async checkout(userId: string, dto: CheckoutDto) {
    await this.businessPolicy.requireRole(userId, dto.businessId, ["owner", "admin"]);
    const secret = this.secretKey;
    if (!secret) {
      throw new ServiceUnavailableException({ code: "BILLING_NOT_CONFIGURED", message: "Online payment isn’t set up for AjoFlow yet." });
    }
    const [payer, business] = await Promise.all([
      this.db.query.users.findFirst({ columns: { id: true, email: true }, where: eq(users.id, userId) }),
      this.db.query.businesses.findFirst({ columns: { id: true, plan: true, planExpiresAt: true }, where: eq(businesses.id, dto.businessId) }),
    ]);
    if (!business) throw new NotFoundException({ code: "BUSINESS_NOT_FOUND", message: "Business not found." });
    if (!payer?.email) {
      throw new BadRequestException({ code: "EMAIL_REQUIRED", message: "Paystack needs an email for your receipt. Add one in Settings, then try again." });
    }
    const current = effectivePlan(business);
    if (PLAN_ORDER.indexOf(current.id) > PLAN_ORDER.indexOf(dto.plan)) {
      throw new ConflictException({
        code: "PLAN_DOWNGRADE_NOT_AVAILABLE",
        message: `Your ${current.name} plan is paid until ${business.planExpiresAt?.toDateString()}. You can choose ${PLANS[dto.plan].name} once it ends.`,
      });
    }

    const plan = PLANS[dto.plan];
    const reference = `AJF-SUB-${randomBytes(8).toString("hex").toUpperCase()}`;
    await this.db.insert(subscriptionPayments).values({
      businessId: business.id,
      userId,
      plan: dto.plan,
      amountKobo: String(plan.priceKobo),
      currency: "NGN",
      reference,
      status: "pending",
    });

    const returnUrl = new URL(dto.returnUrl);
    let response: Response;
    try {
      response = await fetch(`${this.apiUrl}/transaction/initialize`, {
        method: "POST",
        headers: { authorization: `Bearer ${secret}`, "content-type": "application/json" },
        body: JSON.stringify({
          email: payer.email,
          amount: plan.priceKobo,
          currency: "NGN",
          reference,
          callback_url: returnUrl.toString(),
          metadata: { businessId: business.id, plan: dto.plan, product: "ajoflow-subscription" },
        }),
      });
    } catch {
      response = new Response(null, { status: 599 });
    }
    const result = (await response.json().catch(() => null)) as { status?: boolean; data?: { authorization_url?: string } } | null;
    if (!response.ok || !result?.status || !result.data?.authorization_url) {
      await this.db.update(subscriptionPayments).set({ status: "failed" }).where(eq(subscriptionPayments.reference, reference));
      throw new BadGatewayException({ code: "BILLING_UNAVAILABLE", message: "Paystack couldn’t start the payment. Please try again." });
    }
    return { authorizationUrl: result.data.authorization_url, reference };
  }

  /** Checks a payment with Paystack after the organizer returns from checkout. */
  async verify(userId: string, reference: string) {
    const payment = await this.db.query.subscriptionPayments.findFirst({ where: eq(subscriptionPayments.reference, reference) });
    if (!payment) throw new NotFoundException({ code: "PAYMENT_NOT_FOUND", message: "We couldn’t find that payment." });
    await this.businessPolicy.requireRole(userId, payment.businessId, ["owner", "admin"]);
    if (payment.status !== "pending") return this.paymentResult(payment.reference);

    const secret = this.secretKey;
    if (!secret) {
      throw new ServiceUnavailableException({ code: "BILLING_NOT_CONFIGURED", message: "Online payment isn’t set up for AjoFlow yet." });
    }
    let charge: PaystackCharge | null = null;
    try {
      const response = await fetch(`${this.apiUrl}/transaction/verify/${encodeURIComponent(reference)}`, {
        headers: { authorization: `Bearer ${secret}` },
      });
      const result = (await response.json().catch(() => null)) as { status?: boolean; data?: PaystackCharge } | null;
      if (response.ok && result?.status && result.data) charge = result.data;
    } catch {
      charge = null;
    }
    if (!charge) {
      throw new BadGatewayException({ code: "BILLING_UNAVAILABLE", message: "We couldn’t reach Paystack to confirm the payment. Refresh to try again." });
    }
    await this.settle(reference, charge);
    return this.paymentResult(reference);
  }

  /** Paystack's webhook: applies a successful charge once its signature checks out. */
  async webhook(signature: string | undefined, rawBody: Buffer | undefined) {
    const secret = this.secretKey;
    if (!secret || !rawBody) {
      throw new ServiceUnavailableException({ code: "BILLING_NOT_CONFIGURED", message: "Billing isn’t set up." });
    }
    const expected = createHmac("sha512", secret).update(rawBody).digest();
    const given = Buffer.from(signature ?? "", "hex");
    if (given.length !== expected.length || !timingSafeEqual(given, expected)) {
      throw new UnauthorizedException({ code: "INVALID_SIGNATURE", message: "The webhook signature is invalid." });
    }
    const event = JSON.parse(rawBody.toString("utf8")) as { event?: string; data?: PaystackCharge & { reference?: string } };
    const reference = event.data?.reference;
    // Other events, and payments that aren't AjoFlow plans, are acknowledged and ignored.
    if (event.event === "charge.success" && reference?.startsWith("AJF-SUB-") && event.data) {
      const known = await this.db.query.subscriptionPayments.findFirst({ columns: { id: true }, where: eq(subscriptionPayments.reference, reference) });
      if (known) await this.settle(reference, event.data);
    }
    return { received: true };
  }

  /**
   * Applies Paystack's answer about a charge. A successful charge of exactly
   * the expected amount switches the plan on (or extends it); anything else
   * that's final marks the payment failed. Safe to call more than once.
   */
  private async settle(reference: string, charge: PaystackCharge): Promise<void> {
    await this.db.transaction(async (tx) => {
      const [payment] = await tx.select().from(subscriptionPayments).where(eq(subscriptionPayments.reference, reference)).for("update");
      if (!payment || payment.status !== "pending") return;
      if (charge.status !== "success") {
        if (charge.status === "failed" || charge.status === "reversed") {
          await tx.update(subscriptionPayments).set({ status: "failed" }).where(eq(subscriptionPayments.id, payment.id));
        }
        return;
      }
      if (Number(charge.amount) !== Number(payment.amountKobo) || charge.currency !== payment.currency) {
        await tx.update(subscriptionPayments).set({ status: "failed" }).where(eq(subscriptionPayments.id, payment.id));
        return;
      }
      const [business] = await tx
        .select({ plan: businesses.plan, planExpiresAt: businesses.planExpiresAt })
        .from(businesses)
        .where(eq(businesses.id, payment.businessId))
        .for("update");
      const now = new Date();
      // Renewing the same plan adds a month after the current one; a new plan starts now.
      const start = business && business.plan === payment.plan && business.planExpiresAt && business.planExpiresAt > now ? business.planExpiresAt : now;
      const end = addMonth(start);
      await tx.update(businesses).set({ plan: payment.plan as PaidPlanId, planExpiresAt: end }).where(eq(businesses.id, payment.businessId));
      await tx
        .update(subscriptionPayments)
        .set({ status: "paid", paidAt: now, periodStart: start, periodEnd: end })
        .where(eq(subscriptionPayments.id, payment.id));
    });
  }

  private async paymentResult(reference: string) {
    const payment = await this.db.query.subscriptionPayments.findFirst({
      columns: { reference: true, plan: true, status: true, periodEnd: true, amountKobo: true },
      where: eq(subscriptionPayments.reference, reference),
    });
    return payment!;
  }
}
