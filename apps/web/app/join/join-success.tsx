"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { FiArrowRight, FiCalendar, FiCheck, FiLayers, FiUsers } from "react-icons/fi";
import styles from "./join-flow.module.css";

type InvitationSummary = { group: { name: string }; business: { name: string }; nextDueDate: string | null; contributionPlan: null | { amountKobo: number | string; frequency: string } };
type ApiEnvelope<T> = { success: boolean; data?: T; error?: { message?: string } };

export default function JoinSuccess({ code, position }: { code: string; position: string }) {
  const [summary, setSummary] = useState<InvitationSummary | null>(null);

  useEffect(() => {
    if (!code) return;
    let cancelled = false;
    fetch(`/api/v1/groups/invitations/${encodeURIComponent(code)}`, { credentials: "same-origin", cache: "no-store" })
      .then(async (response) => {
        const result = (await response.json()) as ApiEnvelope<InvitationSummary>;
        if (!response.ok || !result.success || !result.data) throw new Error("Unable to load group details");
        if (!cancelled) setSummary(result.data);
      })
      .catch(() => undefined);
    return () => { cancelled = true; };
  }, [code]);

  const memberPosition = Number(position);
  const frequency = summary?.contributionPlan?.frequency ?? "";
  const contribution = summary?.contributionPlan
    ? `${new Intl.NumberFormat("en-NG", { style: "currency", currency: "NGN", maximumFractionDigits: 0 }).format(Number(summary.contributionPlan.amountKobo) / 100)} / ${frequency.charAt(0).toUpperCase()}${frequency.slice(1)}`
    : "Plan to be confirmed";
  const nextDue = summary?.nextDueDate
    ? new Intl.DateTimeFormat("en-NG", { day: "numeric", month: "short", year: "numeric" }).format(new Date(`${summary.nextDueDate.slice(0, 10)}T00:00:00`))
    : "Not scheduled";

  return (
    <main className={styles.successScreen}>
      <header className={styles.detailHeader}><Link className={styles.brand} href="/groups"><span className={styles.brandMark}><FiLayers aria-hidden="true" /></span><span><strong>AjoFlow</strong><small>Member access</small></span></Link></header>
      <section className={styles.successCard}>
        <span className={styles.successMark}><FiCheck aria-hidden="true" /></span>
        <p className={styles.overline}>Membership confirmed</p>
        <h1>You’re in{summary ? `, ${summary.group.name}` : ""}.</h1>
        <p className={styles.successIntro}>Your place in the circle is confirmed. You can now follow contributions and group updates from your member portal.</p>
        {summary && <div className={styles.successSummary}><div><FiLayers aria-hidden="true" /><span>Group</span><strong>{summary.group.name}</strong></div><div><FiUsers aria-hidden="true" /><span>Member</span><strong>{Number.isInteger(memberPosition) && memberPosition > 0 ? `#${memberPosition}` : "Confirmed"}</strong></div><div><FiCalendar aria-hidden="true" /><span>Contribution</span><strong>{contribution}</strong></div><div><FiCalendar aria-hidden="true" /><span>Next due date</span><strong>{nextDue}</strong></div><div><FiUsers aria-hidden="true" /><span>Organizer</span><strong>{summary.business.name}</strong></div></div>}
        <div className={styles.successActions}><Link className={styles.primaryButton} href="/groups">Go to My Groups<FiArrowRight aria-hidden="true" /></Link><Link className={styles.secondaryButton} href="/join">Join another group</Link></div>
        <p className={styles.successFoot}>Your organizer can help with contribution questions and payout order.</p>
      </section>
    </main>
  );
}
