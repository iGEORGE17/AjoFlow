"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { FiArrowRight, FiCalendar, FiCheck, FiInfo, FiLayers, FiUsers } from "react-icons/fi";
import styles from "./join-flow.module.css";
import { apiFetch } from "../../lib/api-fetch";

type InvitationSummary = { group: { id: string; name: string }; organizer: { fullName: string }; business: { name: string }; nextDueDate: string | null; contributionPlan: null | { amountKobo: number | string; frequency: string } };
type Membership = { groupId: string };
type ApiEnvelope<T> = { success: boolean; data?: T; error?: { message?: string } };

export default function JoinSuccess({ code, position }: { code: string; position: string }) {
  const router = useRouter();
  const [isVerifying, setIsVerifying] = useState(true);
  const [summary, setSummary] = useState<InvitationSummary | null>(null);
  const [verificationError, setVerificationError] = useState("");

  useEffect(() => {
    if (!code) {
      router.replace("/join");
      return;
    }
    let cancelled = false;
    async function confirmMembership() {
      let redirecting = false;
      try {
        const [invitationResponse, membershipResponse] = await Promise.all([
          apiFetch(`/api/v1/groups/invitations/${encodeURIComponent(code)}`, { credentials: "same-origin", cache: "no-store" }),
          apiFetch("/api/v1/groups/memberships", { credentials: "same-origin", cache: "no-store" }),
        ]);
        const [invitationResult, membershipResult] = await Promise.all([
          invitationResponse.json() as Promise<ApiEnvelope<InvitationSummary>>,
          membershipResponse.json() as Promise<ApiEnvelope<Membership[]>>,
        ]);
        if (!invitationResponse.ok || !invitationResult.success || !invitationResult.data) {
          throw new Error(invitationResult.error?.message ?? "Unable to load group details.");
        }
        if (!membershipResponse.ok || !membershipResult.success || !membershipResult.data) {
          throw new Error(membershipResult.error?.message ?? "Unable to confirm your membership.");
        }
        const isMember = membershipResult.data.some((membership) => membership.groupId === invitationResult.data!.group.id);
        if (!isMember) {
          redirecting = true;
          router.replace(`/join/preview?code=${encodeURIComponent(code)}`);
          return;
        }
        if (!cancelled) setSummary(invitationResult.data);
      } catch (error) {
        if (!cancelled) setVerificationError(error instanceof Error ? error.message : "Unable to confirm your membership.");
      } finally {
        if (!cancelled && !redirecting) setIsVerifying(false);
      }
    }
    void confirmMembership();
    return () => { cancelled = true; };
  }, [code, router]);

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
      {isVerifying ? <section className={styles.loadingCard} role="status"><span className={styles.spinner} /><p>Confirming your group membership…</p></section> : verificationError ? <section className={styles.errorCard} role="alert"><span className={styles.errorIcon}><FiInfo aria-hidden="true" /></span><h2>We couldn’t confirm your membership</h2><p>{verificationError}</p><Link className={styles.primaryButton} href="/groups">Go to My Groups<FiArrowRight aria-hidden="true" /></Link></section> : summary ? (
        <section className={styles.successCard}>
          <span className={styles.successMark}><FiCheck aria-hidden="true" /></span>
          <p className={styles.overline}>Membership confirmed</p>
          <h1>You’re in, {summary.group.name}.</h1>
          <p className={styles.successIntro}>Your place in the circle is confirmed. You can now follow contributions and group updates from your member portal.</p>
          <div className={styles.successSummary}><div><FiLayers aria-hidden="true" /><span>Group</span><strong>{summary.group.name}</strong></div><div><FiUsers aria-hidden="true" /><span>Member</span><strong>{Number.isInteger(memberPosition) && memberPosition > 0 ? `#${memberPosition}` : "Confirmed"}</strong></div><div><FiCalendar aria-hidden="true" /><span>Contribution</span><strong>{contribution}</strong></div><div><FiCalendar aria-hidden="true" /><span>Next due date</span><strong>{nextDue}</strong></div><div><FiUsers aria-hidden="true" /><span>Organizer</span><strong>{summary.organizer.fullName}</strong><small>{summary.business.name}</small></div></div>
          <div className={styles.successActions}><Link className={styles.primaryButton} href="/groups">Go to My Groups<FiArrowRight aria-hidden="true" /></Link><Link className={styles.secondaryButton} href="/join">Join another group</Link></div>
          <p className={styles.successFoot}>Your organizer can help with contribution questions and payout order.</p>
        </section>
      ) : null}
    </main>
  );
}
