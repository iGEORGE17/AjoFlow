"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { FiArrowLeft, FiArrowRight, FiCalendar, FiCheck, FiClock, FiDollarSign, FiInfo, FiLayers, FiLock, FiUsers } from "react-icons/fi";
import styles from "./join-flow.module.css";
import { apiFetch } from "../../lib/api-fetch";

type Invitation = {
  group: {
    id: string;
    name: string;
    description: string | null;
    groupType: string;
    inviteCode: string;
    startDate: string | null;
    maxMembers: number;
    paymentMethod: "cash" | "bank_transfer" | "both";
  };
  organizer: { fullName: string };
  business: { name: string };
  activeMemberCount: number;
  spotsRemaining: number;
  contributionPlan: null | {
    amountKobo: number | string;
    frequency: string;
    startDate: string;
    gracePeriodDays: number;
  };
  nextDueDate: string | null;
  canJoin: boolean;
  joinBlockedReason: string | null;
};
type ApiEnvelope<T> = { success: boolean; data?: T; error?: { message?: string } };
type AcceptedInvitation = { memberNumber: number; alreadyMember: boolean; group: { name: string } };

async function requestApi<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await apiFetch(`/api/v1/${path}`, {
    ...init,
    headers: { ...(init?.body ? { "Content-Type": "application/json" } : {}), ...init?.headers },
    credentials: "same-origin",
    cache: "no-store",
  });
  const result = (await response.json()) as ApiEnvelope<T>;
  if (!response.ok || !result.success || result.data === undefined) {
    throw new Error(result.error?.message ?? `Request failed with HTTP ${response.status}`);
  }
  return result.data;
}

function formatDate(value: string | null | undefined) {
  if (!value) return "Not set";
  return new Intl.DateTimeFormat("en-NG", { day: "numeric", month: "long", year: "numeric" }).format(new Date(`${value.slice(0, 10)}T00:00:00`));
}

function formatAmount(amountKobo: number | string) {
  const naira = Number(amountKobo) / 100;
  return new Intl.NumberFormat("en-NG", { style: "currency", currency: "NGN", maximumFractionDigits: 0 }).format(naira);
}

function formatLabel(value: string) {
  return value.split("_").map((word) => word.charAt(0).toUpperCase() + word.slice(1)).join(" ");
}

export default function GroupPreview({ code }: { code: string }) {
  const router = useRouter();
  const [invitation, setInvitation] = useState<Invitation | null>(null);
  const [loading, setLoading] = useState(true);
  const [joining, setJoining] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    setInvitation(null);
    setError("");
    setLoading(true);
    if (!code.trim()) {
      setError("An invitation code is required to preview this group.");
      setLoading(false);
      return () => { cancelled = true; };
    }
    requestApi<Invitation>(`groups/invitations/${encodeURIComponent(code)}`)
      .then((data) => { if (!cancelled) setInvitation(data); })
      .catch((reason: unknown) => { if (!cancelled) setError(reason instanceof Error ? reason.message : "Unable to load this invitation."); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [code]);

  async function joinGroup() {
    if (!invitation || joining || !invitation.canJoin) return;
    setJoining(true);
    setError("");
    try {
      const result = await requestApi<AcceptedInvitation>(`groups/invitations/${encodeURIComponent(code)}/accept`, { method: "POST", body: "{}" });
      router.push(`/join/success?code=${encodeURIComponent(code)}&position=${result.memberNumber}`);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Unable to join this group. Please try again.");
      setJoining(false);
    }
  }

  return (
    <main className={styles.detailScreen}>
      <header className={styles.detailHeader}><Link className={styles.brand} href="/groups"><span className={styles.brandMark}><FiLayers aria-hidden="true" /></span><span><strong>AjoFlow</strong><small>Group invitation</small></span></Link><Link className={styles.headerLink} href="/join"><FiArrowLeft aria-hidden="true" />Enter another code</Link></header>
      <div className={styles.detailBody}>
        <div className={styles.detailHeading}><span className={styles.overline}>You’ve been invited</span><h1>Review this group</h1><p>Take a look at the schedule and group details before joining.</p></div>
        {loading ? <section className={styles.loadingCard} role="status"><span className={styles.spinner} /><p>Loading invitation details…</p></section> : error && !invitation ? <section className={styles.errorCard} role="alert"><span className={styles.errorIcon}><FiInfo aria-hidden="true" /></span><h2>We couldn’t open this invite</h2><p>{error}</p><Link className={styles.primaryButton} href="/join">Enter another code<FiArrowRight aria-hidden="true" /></Link></section> : invitation ? (
          <div className={styles.previewLayout}>
            <section className={styles.groupPreviewCard}>
              <div className={styles.groupIdentity}><span className={styles.groupIcon}><FiLayers aria-hidden="true" /></span><div><span className={styles.groupType}>{formatLabel(invitation.group.groupType)}</span><h2>{invitation.group.name}</h2><p>{invitation.business.name} · Code: {invitation.group.inviteCode}</p></div></div>
              <div className={styles.inviteBadge}><FiCheck aria-hidden="true" />Invitation verified</div>
              <div className={styles.organizerRow}><span className={styles.organizerAvatar}>{invitation.organizer.fullName.split(/\s+/).map((part) => part[0]).slice(0, 2).join("").toUpperCase()}</span><span><small>Organized by</small><strong>{invitation.organizer.fullName}</strong></span></div>
              <div className={styles.ruleBox}><h3>About this group</h3><p>{invitation.group.description || "The organizer hasn’t added a group description yet."}</p></div>
              {invitation.contributionPlan && <div className={styles.ruleBox}><h3>Important group rules</h3><ul className={styles.ruleList}><li>Payments go directly to the organizer and are recorded in AjoFlow.</li><li>Each contribution has a {invitation.contributionPlan.gracePeriodDays}-day grace period.</li><li>Membership is limited to {invitation.group.maxMembers} people.</li></ul></div>}
              <div className={styles.capacity}><span><FiUsers aria-hidden="true" />Members</span><strong>{invitation.activeMemberCount} of {invitation.group.maxMembers}</strong><div className={styles.capacityTrack}><i style={{ width: `${Math.min(100, (invitation.activeMemberCount / invitation.group.maxMembers) * 100)}%` }} /></div><small>{invitation.spotsRemaining} {invitation.spotsRemaining === 1 ? "spot" : "spots"} remaining</small></div>
            </section>
            <aside className={styles.planCard}>
              <h2>Contribution plan</h2>
              {invitation.contributionPlan ? <>
                <div className={styles.amountBlock}><span>Contribution per cycle</span><strong>{formatAmount(invitation.contributionPlan.amountKobo)}</strong><small>{formatLabel(invitation.contributionPlan.frequency)}</small></div>
                <div className={styles.planRows}><div><FiCalendar aria-hidden="true" /><span>Group starts</span><strong>{formatDate(invitation.group.startDate || invitation.contributionPlan.startDate)}</strong></div><div><FiClock aria-hidden="true" /><span>Next due date</span><strong>{formatDate(invitation.nextDueDate)}</strong></div><div><FiDollarSign aria-hidden="true" /><span>Payment accepted</span><strong>{invitation.group.paymentMethod === "both" ? "Cash or bank transfer" : formatLabel(invitation.group.paymentMethod)}</strong></div><div><FiInfo aria-hidden="true" /><span>Grace period</span><strong>{invitation.contributionPlan.gracePeriodDays} days</strong></div></div>
              </> : <p className={styles.planMissing}>The organizer has not added a contribution schedule yet. You can still join and review the plan with them.</p>}
              {error && <p className={styles.error} role="alert">{error}</p>}
              {!invitation.canJoin && <p className={styles.blockedNotice} role="status">{invitation.joinBlockedReason}</p>}
              <button className={styles.primaryButton} disabled={!invitation.canJoin || joining} onClick={() => void joinGroup()} type="button">{joining ? "Joining group…" : "Accept invitation"}<FiArrowRight aria-hidden="true" /></button>
              <Link className={styles.notNow} href="/groups">Not now</Link>
              <p className={styles.privacyNote}><FiLock aria-hidden="true" />You can leave the group later from My Groups.</p>
            </aside>
          </div>
        ) : null}
      </div>
    </main>
  );
}
