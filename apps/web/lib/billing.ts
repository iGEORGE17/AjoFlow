import { useEffect, useSyncExternalStore } from "react";
import { apiSend } from "./money-actions";
import { apiGet } from "./workspace-data";

// Workspace plans and Paystack billing.

export type PlanId = "starter" | "professional" | "business";

export type PlanDefinition = {
  id: PlanId;
  name: string;
  priceKobo: number;
  maxRunningCircles: number | null;
  maxMembersPerCircle: number;
};

export type SubscriptionPayment = {
  id: string;
  plan: Exclude<PlanId, "starter">;
  amountKobo: string;
  reference: string;
  status: "pending" | "paid" | "failed";
  periodStart: string | null;
  periodEnd: string | null;
  paidAt: string | null;
  createdAt: string;
};

export type BillingSummary = {
  business: { id: string; name: string };
  plan: PlanId;
  planExpiresAt: string | null;
  lapsedPlan: PlanId | null;
  plans: PlanDefinition[];
  usage: { runningCircles: number; largestCircleMembers: number };
  billingEnabled: boolean;
  canManage: boolean;
  payments: SubscriptionPayment[];
};

export function loadBilling(businessId: string) {
  return apiGet<BillingSummary>(`billing/${encodeURIComponent(businessId)}`);
}

/** Starts a Paystack checkout; returns the page to send the organizer to. */
export function startCheckout(businessId: string, plan: Exclude<PlanId, "starter">) {
  const returnUrl = `${window.location.origin}/subscription`;
  return apiSend<{ authorizationUrl: string; reference: string }>("billing/checkout", "POST", { businessId, plan, returnUrl });
}

export function verifyPayment(reference: string) {
  return apiSend<{ reference: string; plan: Exclude<PlanId, "starter">; status: SubscriptionPayment["status"]; periodEnd: string | null }>(
    "billing/verify",
    "POST",
    { reference },
  );
}

// ------------------------------------------------- sidebar plan label

type PlanLabel = { name: string; detail: string };
let label: PlanLabel | null = null;
let loading: Promise<void> | null = null;
const listeners = new Set<() => void>();
const planNames: Record<PlanId, string> = { starter: "Starter", professional: "Professional", business: "Business" };
const shortDate = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short" });

function setLabel(next: PlanLabel) {
  label = next;
  for (const listener of listeners) listener();
}

/** Refreshes the sidebar's plan label, e.g. after a payment. */
export function reloadPlanLabel(): void {
  if (loading) return;
  loading = apiGet<Array<{ plan?: PlanId; planExpiresAt?: string | null; membershipRole: string }>>("businesses")
    .then((list) => {
      // The business the person runs, else the first they work in.
      const business = list.find((item) => item.membershipRole === "owner") ?? list[0];
      const expires = business?.planExpiresAt ? new Date(business.planExpiresAt) : null;
      const paid = business?.plan && business.plan !== "starter" && expires && expires > new Date();
      setLabel(paid
        ? { name: `${planNames[business.plan!]} Plan`, detail: `Paid until ${shortDate.format(expires)}` }
        : { name: "Starter Plan · Free", detail: "Workspace plan" });
    })
    .catch(() => undefined)
    .finally(() => {
      loading = null;
    });
}

export function usePlanLabel(): PlanLabel {
  const current = useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => label,
    () => null,
  );
  useEffect(() => {
    if (!label) reloadPlanLabel();
  }, []);
  return current ?? { name: "Starter Plan · Free", detail: "Workspace plan" };
}
