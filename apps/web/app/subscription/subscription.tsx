"use client";

import { useState } from "react";
import { FiArrowUpRight, FiCheck, FiCheckCircle, FiCreditCard, FiInfo, FiX } from "react-icons/fi";
import WorkspaceShell from "../workspace-shell";
import EmptyState from "../empty-state";
import styles from "./subscription.module.css";

type PlanName = "Starter" | "Professional" | "Business";

const plans: { name: PlanName; price: string; cadence: string; description: string; features: string[] }[] = [
  { name: "Starter", price: "Free", cadence: "forever", description: "A simple start for one savings group.", features: ["1 active group", "Up to 10 members", "Basic contribution tracking", "Basic reports"] },
  { name: "Professional", price: "₦2,500", cadence: "/ month", description: "More tools for growing community savings.", features: ["Up to 5 active groups", "Up to 100 members", "Automated payment reminders", "PDF and CSV reports", "Payment receipts", "Payout management"] },
  { name: "Business", price: "₦6,000", cadence: "/ month", description: "Extra capacity for established teams.", features: ["Unlimited groups", "Up to 500 members", "Advanced analytics & reports", "Branded receipts", "Multiple staff accounts", "Priority support"] },
];

const planOrder: PlanName[] = ["Starter", "Professional", "Business"];

function Subscription() {
  const [currentPlan, setCurrentPlan] = useState<PlanName>("Starter");
  const [pendingPlan, setPendingPlan] = useState<PlanName | null>(null);
  const [notice, setNotice] = useState("");
  const groupUsage = currentPlan === "Starter" ? "Free forever · 1 active group limit" : currentPlan === "Professional" ? "4 of 5 active groups used" : "4 active groups";
  const invoiceRows: { id: string; date: string; plan: string; amount: string; status: string }[] = [];

  function changePlan() {
    if (!pendingPlan) return;
    setCurrentPlan(pendingPlan);
    setNotice(`${pendingPlan} is now shown as your plan in this preview. No billing changes were made.`);
    setPendingPlan(null);
  }

  return (
    <WorkspaceShell activeSection="Subscription">
      {notice && <div className={styles.notice} role="status"><span>{notice}</span><button aria-label="Dismiss message" onClick={() => setNotice("")} type="button"><FiX aria-hidden="true" /></button></div>}

      <section className={styles.pageHeading}>
        <div><span className={styles.eyebrow}>Workspace plan</span><h1>Subscription &amp; Billing</h1><p>You are currently on the <strong>{currentPlan}</strong> plan ({groupUsage}).</p></div>
        <span className={styles.billingBadge}><FiCreditCard aria-hidden="true" />{currentPlan === "Starter" ? "Free plan" : "Monthly billing"}</span>
      </section>

      <section className={styles.planGrid} aria-label="Available subscription plans">
        {plans.map((plan) => {
          const active = plan.name === currentPlan;
          const recommended = plan.name === "Professional";
          const actionLabel = planOrder.indexOf(plan.name) > planOrder.indexOf(currentPlan) ? `Upgrade to ${plan.name}` : plan.name === "Starter" ? "Downgrade to Starter" : `Switch to ${plan.name}`;
          return (
            <article className={`${styles.planCard} ${active ? styles.currentPlan : ""} ${recommended ? styles.recommendedPlan : ""}`} key={plan.name}>
              <div className={styles.planCardTop}>
                <div><h2>{plan.name}</h2><p>{plan.description}</p></div>
                {recommended && <span className={styles.recommendedBadge}>Recommended</span>}
              </div>
              <div className={styles.price}><strong>{plan.price}</strong><span>{plan.cadence}</span></div>
              <ul>{plan.features.map((feature) => <li key={feature}><FiCheck aria-hidden="true" />{feature}</li>)}</ul>
              {active ? <button aria-current="true" className={styles.currentButton} disabled type="button"><FiCheckCircle aria-hidden="true" />Current Plan</button> : <button className={recommended ? styles.secondaryButton : styles.primaryButton} onClick={() => setPendingPlan(plan.name)} type="button">{actionLabel}<FiArrowUpRight aria-hidden="true" /></button>}
            </article>
          );
        })}
      </section>

      <section className={styles.billingCard} aria-labelledby="billing-history-title">
        <header><div><h2 id="billing-history-title">Billing History</h2><p>Invoices for your AjoFlow workspace.</p></div><span className={styles.historyCount}>{invoiceRows.length} invoices</span></header>
        {invoiceRows.length > 0 ? <div className={styles.tableScroll}><table><thead><tr><th scope="col">Invoice</th><th scope="col">Date</th><th scope="col">Plan</th><th className={styles.amount} scope="col">Amount</th><th scope="col">Status</th></tr></thead><tbody>{invoiceRows.map((invoice) => <tr key={invoice.id}><td><strong>{invoice.id}</strong></td><td>{invoice.date}</td><td>{invoice.plan}</td><td className={styles.amount}>{invoice.amount}</td><td><span className={styles.paidStatus}><FiCheckCircle aria-hidden="true" />{invoice.status}</span></td></tr>)}</tbody></table></div> : <EmptyState compact icon={<FiCreditCard aria-hidden="true" />} title="No invoices yet" description="Billing receipts will appear here when your workspace has a paid subscription." />}
      </section>

      <p className={styles.previewNote}><FiInfo aria-hidden="true" />Plan selection is a local preview. Billing is not connected.</p>

      {pendingPlan && <div className={styles.modalBackdrop} onMouseDown={(event) => { if (event.target === event.currentTarget) setPendingPlan(null); }}>
        <section aria-labelledby="plan-confirm-title" aria-modal="true" className={styles.confirmDialog} role="dialog">
          <button aria-label="Close dialog" className={styles.closeDialog} onClick={() => setPendingPlan(null)} type="button"><FiX aria-hidden="true" /></button>
          <span className={styles.dialogIcon}><FiCreditCard aria-hidden="true" /></span>
          <h2 id="plan-confirm-title">Switch to {pendingPlan}?</h2>
          <p>This will update the plan shown in this preview. No payment method will be charged and no live subscription will change.</p>
          <div className={styles.dialogActions}><button className={styles.cancelButton} onClick={() => setPendingPlan(null)} type="button">Keep current plan</button><button className={styles.primaryButton} onClick={changePlan} type="button">Confirm preview change</button></div>
        </section>
      </div>}
    </WorkspaceShell>
  );
}

export default Subscription;
