"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { FiAlertTriangle, FiArrowUpRight, FiCheck, FiCheckCircle, FiChevronDown, FiCreditCard, FiInfo, FiLock, FiRefreshCw, FiX, FiXCircle } from "react-icons/fi";
import WorkspaceShell from "../workspace-shell";
import EmptyState from "../empty-state";
import styles from "./subscription.module.css";
import { loadBusinesses, type Business } from "../../lib/account-actions";
import { loadBilling, reloadPlanLabel, startCheckout, verifyPayment, type BillingSummary, type PlanDefinition, type PlanId } from "../../lib/billing";
import { money } from "../../lib/membership";
import { formatDate } from "../../lib/workspace-data";

type PaidPlan = Exclude<PlanId, "starter">;
const planOrder: PlanId[] = ["starter", "professional", "business"];
const descriptions: Record<PlanId, string> = {
  starter: "For one savings circle getting started.",
  professional: "For organizers running several circles.",
  business: "For established groups with many circles.",
};

function features(plan: PlanDefinition): string[] {
  return [
    plan.maxRunningCircles === null ? "Unlimited running circles" : plan.maxRunningCircles === 1 ? "1 running circle" : `Up to ${plan.maxRunningCircles} running circles`,
    `Up to ${plan.maxMembersPerCircle} members per circle`,
    ...(plan.id === "starter"
      ? ["Contributions, dues and payouts", "Reports and CSV export", "Staff accounts"]
      : ["Everything in Starter"]),
  ];
}

const errorMessage = (error: unknown, fallback: string) => (error instanceof Error ? error.message : fallback);

/** Reads Paystack's `?reference=` (or `?trxref=`) once, then removes it from the address bar. */
function takeReturnedReference(): string | null {
  const params = new URLSearchParams(window.location.search);
  const reference = params.get("reference") ?? params.get("trxref");
  if (reference) window.history.replaceState(null, "", window.location.pathname);
  return reference;
}

function Subscription() {
  const [businesses, setBusinesses] = useState<Business[] | null>(null);
  const [businessId, setBusinessId] = useState("");
  const [summary, setSummary] = useState<BillingSummary | null>(null);
  const [loadError, setLoadError] = useState("");
  const [notice, setNotice] = useState<{ tone: "success" | "error" | "info"; text: string } | null>(null);
  const [pending, setPending] = useState<PaidPlan | null>(null);
  const [checkoutError, setCheckoutError] = useState("");
  const [redirecting, setRedirecting] = useState(false);

  const loadSummary = useCallback(async (id: string) => {
    try {
      setSummary(await loadBilling(id));
      setLoadError("");
    } catch (error) {
      setLoadError(errorMessage(error, "Your plan couldn’t be loaded."));
    }
  }, []);

  useEffect(() => {
    // Loading on mount; the state updates happen after the requests resolve.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void (async () => {
      try {
        const reference = takeReturnedReference();
        if (reference) {
          setNotice({ tone: "info", text: "Confirming your payment with Paystack…" });
          try {
            const result = await verifyPayment(reference);
            const name = result.plan === "business" ? "Business" : "Professional";
            setNotice(result.status === "paid"
              ? { tone: "success", text: `Payment received. You’re on ${name}${result.periodEnd ? ` until ${formatDate(result.periodEnd)}` : ""}.` }
              : result.status === "failed"
                ? { tone: "error", text: "That payment didn’t go through, so your plan hasn’t changed. You weren’t charged for a plan." }
                : { tone: "info", text: "Paystack hasn’t confirmed the payment yet. Refresh in a minute; your plan switches on as soon as it’s confirmed." });
            reloadPlanLabel();
          } catch (error) {
            setNotice({ tone: "error", text: errorMessage(error, "We couldn’t confirm the payment.") });
          }
        }
        const list = await loadBusinesses();
        setBusinesses(list);
        const first = list.find((item) => item.membershipRole === "owner") ?? list[0];
        if (first) {
          setBusinessId(first.id);
          await loadSummary(first.id);
        }
      } catch (error) {
        setLoadError(errorMessage(error, "Your plan couldn’t be loaded."));
        setBusinesses([]);
      }
    })();
  }, [loadSummary]);

  useEffect(() => {
    if (!pending) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !redirecting) setPending(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [pending, redirecting]);

  function chooseBusiness(id: string) {
    setBusinessId(id);
    setSummary(null);
    void loadSummary(id);
  }

  async function goToCheckout() {
    if (!pending || !summary) return;
    setRedirecting(true);
    setCheckoutError("");
    try {
      const { authorizationUrl } = await startCheckout(summary.business.id, pending);
      window.location.assign(authorizationUrl);
    } catch (error) {
      setCheckoutError(errorMessage(error, "Checkout couldn’t be started."));
      setRedirecting(false);
    }
  }

  const current = summary?.plans.find((plan) => plan.id === summary.plan);
  const paidUntil = summary?.planExpiresAt ? formatDate(summary.planExpiresAt) : null;
  const pendingPlan = summary?.plans.find((plan) => plan.id === pending);
  const renewing = pending !== null && pending === summary?.plan;

  return (
    <WorkspaceShell activeSection="Subscription">
      {notice && <div className={`${styles.notice} ${notice.tone === "error" ? styles.noticeError : ""}`} role="status"><span>{notice.text}</span><button aria-label="Dismiss message" onClick={() => setNotice(null)} type="button"><FiX aria-hidden="true" /></button></div>}

      <section className={styles.pageHeading}>
        <div>
          <span className={styles.eyebrow}>Workspace plan</span>
          <h1>Subscription &amp; Billing</h1>
          <p>{summary && current
            ? <>{summary.business.name} is on the <strong>{current.name}</strong> plan{paidUntil ? <>, paid until <strong>{paidUntil}</strong></> : " (free)"}.</>
            : "Your plan sets how many circles you can run and how many members each can have."}</p>
        </div>
        <div className={styles.headingSide}>
          {businesses && businesses.length > 1 && <label className={styles.businessPicker}><span className={styles.visuallyHidden}>Business</span><select onChange={(event) => chooseBusiness(event.currentTarget.value)} value={businessId}>{businesses.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select><FiChevronDown aria-hidden="true" /></label>}
          {summary && <span className={styles.billingBadge}><FiCreditCard aria-hidden="true" />{summary.plan === "starter" ? "Free plan" : "Paid monthly"}</span>}
        </div>
      </section>

      {loadError ? <section className={styles.billingCard} role="alert"><p className={styles.errorText}>{loadError}</p></section>
        : businesses && businesses.length === 0 ? <EmptyState icon={<FiCreditCard aria-hidden="true" />} title="No workspace yet" description="Your workspace and its plan are set up when you create your first circle. Every workspace starts on the free Starter plan." primaryAction={<Link className={styles.primaryButton} href="/groups/new">Create a circle</Link>} />
          : !summary || !current ? <p className={styles.loading} role="status">Loading your plan…</p>
            : <>
              {summary.lapsedPlan && <div className={styles.warning} role="status"><FiAlertTriangle aria-hidden="true" /><p>Your {summary.plans.find((plan) => plan.id === summary.lapsedPlan)?.name} plan has ended, so {summary.business.name} is back on Starter. Circles already running carry on; renew to open new ones or add members past Starter’s limits.</p></div>}

              <section aria-labelledby="usage-title" className={styles.usageCard}>
                <h2 id="usage-title">Usage on {current.name}</h2>
                <div className={styles.usageGrid}>
                  <Usage label="Running circles" used={summary.usage.runningCircles} limit={current.maxRunningCircles} note="Active and paused circles. Drafts and completed circles don’t count." />
                  <Usage label="Largest circle" used={summary.usage.largestCircleMembers} limit={current.maxMembersPerCircle} note="Members in your biggest running circle." unit="members" />
                </div>
              </section>

              <section className={styles.planGrid} aria-label="Plans">
                {summary.plans.map((plan) => {
                  const active = plan.id === summary.plan;
                  const rank = planOrder.indexOf(plan.id) - planOrder.indexOf(summary.plan);
                  const recommended = plan.id === "professional" && summary.plan === "starter";
                  let action: { label: string; disabled: boolean; reason?: string };
                  if (plan.id === "starter") {
                    action = active ? { label: "Current plan", disabled: true } : { label: "Free plan", disabled: true, reason: `You’ll move to Starter if you don’t renew by ${paidUntil}.` };
                  } else if (rank < 0) {
                    action = { label: `Available after ${paidUntil}`, disabled: true, reason: `Your ${current.name} plan is paid until then.` };
                  } else {
                    action = { label: active ? "Renew for a month" : `Upgrade to ${plan.name}`, disabled: !summary.canManage || !summary.billingEnabled };
                  }
                  return (
                    <article className={`${styles.planCard} ${active ? styles.currentPlan : ""} ${recommended ? styles.recommendedPlan : ""}`} key={plan.id}>
                      <div className={styles.planCardTop}>
                        <div><h2>{plan.name}</h2><p>{descriptions[plan.id]}</p></div>
                        {active ? <span className={styles.currentBadge}>Current</span> : recommended ? <span className={styles.recommendedBadge}>Recommended</span> : null}
                      </div>
                      <div className={styles.price}><strong>{plan.priceKobo ? money(plan.priceKobo / 100) : "Free"}</strong><span>{plan.priceKobo ? "/ month" : "forever"}</span></div>
                      <ul>{features(plan).map((feature) => <li key={feature}><FiCheck aria-hidden="true" />{feature}</li>)}</ul>
                      {action.disabled && (active || plan.id === "starter" || rank < 0)
                        ? <button aria-current={active ? "true" : undefined} className={styles.currentButton} disabled type="button">{active ? <FiCheckCircle aria-hidden="true" /> : <FiLock aria-hidden="true" />}{action.label}</button>
                        : <button className={recommended ? styles.primaryButton : styles.secondaryButton} disabled={action.disabled} onClick={() => { setCheckoutError(""); setPending(plan.id as PaidPlan); }} type="button">{active ? <FiRefreshCw aria-hidden="true" /> : null}{action.label}{!active && <FiArrowUpRight aria-hidden="true" />}</button>}
                      {action.reason && <small className={styles.planNote}>{action.reason}</small>}
                    </article>
                  );
                })}
              </section>

              {!summary.billingEnabled && <p className={styles.previewNote}><FiInfo aria-hidden="true" />Online payment isn’t set up yet, so plans can’t be bought here for now.</p>}
              {summary.billingEnabled && !summary.canManage && <p className={styles.previewNote}><FiInfo aria-hidden="true" />Only the owner or an admin of {summary.business.name} can change its plan.</p>}

              {summary.canManage && <section className={styles.billingCard} aria-labelledby="billing-history-title">
                <header><div><h2 id="billing-history-title">Billing History</h2><p>Payments for {summary.business.name}, made through Paystack.</p></div><span className={styles.historyCount}>{summary.payments.length} payment{summary.payments.length === 1 ? "" : "s"}</span></header>
                {summary.payments.length > 0 ? <div className={styles.tableScroll}><table>
                  <thead><tr><th scope="col">Date</th><th scope="col">Plan</th><th scope="col">Covers</th><th className={styles.amount} scope="col">Amount</th><th scope="col">Status</th><th scope="col">Reference</th></tr></thead>
                  <tbody>{summary.payments.map((payment) => <tr key={payment.id}>
                    <td>{formatDate(payment.paidAt ?? payment.createdAt)}</td>
                    <td>{payment.plan === "business" ? "Business" : "Professional"}</td>
                    <td>{payment.periodStart && payment.periodEnd ? `${formatDate(payment.periodStart)} – ${formatDate(payment.periodEnd)}` : "—"}</td>
                    <td className={styles.amount}>{money(Number(payment.amountKobo) / 100)}</td>
                    <td>{payment.status === "paid" ? <span className={styles.paidStatus}><FiCheckCircle aria-hidden="true" />Paid</span> : <span className={styles.failedStatus}><FiXCircle aria-hidden="true" />Failed</span>}</td>
                    <td className={styles.reference}>{payment.reference}</td>
                  </tr>)}</tbody>
                </table></div> : <EmptyState compact icon={<FiCreditCard aria-hidden="true" />} title="No payments yet" description="Payments for paid plans will appear here." />}
              </section>}
            </>}

      {pending && pendingPlan && summary && <div className={styles.modalBackdrop} onMouseDown={(event) => { if (event.target === event.currentTarget && !redirecting) setPending(null); }}>
        <section aria-labelledby="plan-confirm-title" aria-modal="true" className={styles.confirmDialog} role="dialog">
          <button aria-label="Close dialog" className={styles.closeDialog} disabled={redirecting} onClick={() => setPending(null)} type="button"><FiX aria-hidden="true" /></button>
          <span className={styles.dialogIcon}><FiCreditCard aria-hidden="true" /></span>
          <h2 id="plan-confirm-title">{renewing ? `Renew ${pendingPlan.name} for a month?` : `Upgrade to ${pendingPlan.name}?`}</h2>
          <p>
            You’ll pay <strong>{money(pendingPlan.priceKobo / 100)}</strong> on Paystack’s secure checkout.{" "}
            {renewing && paidUntil
              ? <>Your plan then runs a month past {paidUntil}.</>
              : <>{pendingPlan.name} starts as soon as the payment is confirmed and lasts a month.{summary.plan !== "starter" ? ` Any time left on ${current?.name} isn’t carried over.` : ""}</>}
          </p>
          {checkoutError && <p className={styles.errorText} role="alert">{checkoutError}</p>}
          <div className={styles.dialogActions}><button className={styles.cancelButton} disabled={redirecting} onClick={() => setPending(null)} type="button">Not now</button><button className={styles.primaryButton} disabled={redirecting} onClick={() => void goToCheckout()} type="button">{redirecting ? "Opening Paystack…" : `Pay ${money(pendingPlan.priceKobo / 100)}`}</button></div>
        </section>
      </div>}
    </WorkspaceShell>
  );
}

function Usage({ label, used, limit, note, unit }: { label: string; used: number; limit: number | null; note: string; unit?: string }) {
  const over = limit !== null && used > limit;
  const full = limit !== null && used >= limit;
  const percent = limit === null ? 0 : Math.min(100, Math.round((used / limit) * 100));
  return (
    <div className={styles.usageItem}>
      <div className={styles.usageTop}><span>{label}</span><strong>{used}{limit === null ? "" : ` of ${limit}`}{unit ? ` ${unit}` : ""}</strong></div>
      {limit === null
        ? <p className={styles.usageNote}>No limit on this plan.</p>
        : <span aria-label={`${label}: ${used} of ${limit}`} aria-valuemax={limit} aria-valuemin={0} aria-valuenow={Math.min(used, limit)} className={styles.usageTrack} role="progressbar"><i className={over ? styles.usageOver : full ? styles.usageFull : ""} style={{ width: `${percent}%` }} /></span>}
      <p className={styles.usageNote}>{over ? "Over this plan’s limit. These carry on, but you can’t add more until you upgrade." : full ? "At the limit. Upgrade to add more." : note}</p>
    </div>
  );
}

export default Subscription;
