"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { FiAlertCircle, FiArrowLeft, FiCopy, FiDownload, FiInfo } from "react-icons/fi";
import WorkspaceShell from "../../workspace-shell";
import { useAuth } from "../../auth-provider";
import { apiGet, formatDate, hasFallenDue, koboToNaira, type ApiContribution, type ApiGroup, type ApiPayoutSchedule } from "../../../lib/workspace-data";
import {
  frequencyLabels,
  loadMembershipData,
  money,
  paidByDue,
  paymentMethodLabels,
  periodUnits,
  summarizeMembership,
  type MembershipData,
} from "../../../lib/membership";
import styles from "./my-membership.module.css";

type GroupDetail = ApiGroup & {
  inviteCode: string;
  createdBy: { fullName: string } | null;
  business: ApiGroup["business"] & {
    settlementBankName?: string | null;
    settlementAccountNumber?: string | null;
    settlementAccountName?: string | null;
  };
};

type RowStatus = "Paid" | "Part paid" | "Pending" | "Upcoming" | "Overdue" | "Waived" | "Cancelled";

type HistoryRow = {
  id: string;
  date: string;
  period: string;
  method: string;
  amount: string;
  status: RowStatus;
  reference: string;
};

const groupTypeLabels: Record<ApiGroup["groupType"], string> = {
  rotational_ajo: "Rotating Ajo",
  fixed_savings: "Fixed Savings",
  general_contribution: "General Contribution",
  cooperative: "Cooperative Contribution",
};

const dueStatusLabels: Record<string, RowStatus> = {
  paid: "Paid",
  partially_paid: "Part paid",
  pending: "Pending",
  overdue: "Overdue",
  waived: "Waived",
  cancelled: "Cancelled",
};

const payoutStatusLabels: Record<ApiPayoutSchedule["status"], string> = {
  scheduled: "Upcoming",
  due: "Due now",
  paid: "Paid",
  delayed: "Delayed",
  cancelled: "Cancelled",
};

const pageSize = 8;

function statusClass(status: RowStatus) {
  if (status === "Paid") return styles.badgePaid;
  if (status === "Overdue") return styles.badgeOverdue;
  if (status === "Part paid") return styles.badgeWarning;
  return styles.badgeNeutral;
}

/** The member's dues and payments as one list, newest first. */
function buildHistory(data: MembershipData, userId: string): HistoryRow[] {
  const dues = data.dues
    .filter((due) => due.member.id === userId)
    .sort((left, right) => left.dueDate.localeCompare(right.dueDate));
  const contributions = data.contributions.filter(
    (record) => record.member.id === userId && record.status === "confirmed",
  );
  const paid = paidByDue(data, userId);
  const periodNumbers = new Map<string, number>();
  const dueIds = new Set(dues.map((due) => due.id));
  const rows: HistoryRow[] = dues.map((due) => {
    const number = (periodNumbers.get(due.plan.id) ?? 0) + 1;
    periodNumbers.set(due.plan.id, number);
    const payments = contributions
      .filter((record) => record.due?.id === due.id)
      .sort((left, right) => left.recordedAt.localeCompare(right.recordedAt));
    const expected = koboToNaira(due.expectedAmountKobo);
    const paidAmount = paid.get(due.id) ?? 0;
    const status: RowStatus = paidAmount >= expected && expected > 0 ? "Paid"
      : due.status === "pending" && !hasFallenDue(due) ? "Upcoming"
        : dueStatusLabels[due.status] ?? "Pending";
    return {
      id: due.id,
      date: payments.at(-1)?.recordedAt ?? due.dueDate,
      period: `${periodUnits[due.plan.frequency] ?? "Period"} ${number}`,
      method: [...new Set(payments.map((record) => paymentMethodLabels[record.paymentMethod]))].join(", ") || "—",
      amount: status === "Part paid" ? `${money(paidAmount)} of ${money(expected)}` : money(paidAmount > 0 ? paidAmount : expected),
      status,
      reference: payments.map((record) => record.reference).filter(Boolean).join(", ") || "—",
    };
  });
  const unlinked: HistoryRow[] = contributions
    .filter((record) => !record.due || !dueIds.has(record.due.id))
    .map((record: ApiContribution) => ({
      id: record.id,
      date: record.recordedAt,
      period: "Extra payment",
      method: paymentMethodLabels[record.paymentMethod],
      amount: money(koboToNaira(record.amountKobo)),
      status: "Paid",
      reference: record.reference ?? "—",
    }));
  return [...rows, ...unlinked].sort((left, right) => right.date.localeCompare(left.date));
}

export default function MyMembership() {
  const { user } = useAuth();
  const [group, setGroup] = useState<GroupDetail | null>(null);
  const [data, setData] = useState<MembershipData | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [page, setPage] = useState(1);

  const load = useCallback(async () => {
    const groupId = new URLSearchParams(window.location.search).get("groupId");
    if (!groupId) {
      setLoadError("No group was chosen. Open a group from My Groups to see your membership.");
      setIsLoading(false);
      return;
    }
    setIsLoading(true);
    setLoadError("");
    try {
      const [groupDetail, membershipData] = await Promise.all([
        apiGet<GroupDetail>(`groups/${encodeURIComponent(groupId)}`),
        loadMembershipData(groupId),
      ]);
      setGroup(groupDetail);
      setData(membershipData);
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : "Unable to load your membership.");
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const userId = user?.id ?? "";
  const summary = useMemo(() => (data && userId ? summarizeMembership(data, userId) : null), [data, userId]);
  const history = useMemo(() => (data && userId ? buildHistory(data, userId) : []), [data, userId]);
  const mySlots = useMemo(
    () => (data?.payoutSchedules ?? [])
      .filter((schedule) => schedule.member.id === userId && schedule.status !== "cancelled")
      .sort((left, right) => left.payoutPosition - right.payoutPosition),
    [data, userId],
  );
  const membership = data?.members.find((member) => member.user.id === userId);
  const memberCount = data?.members.filter((member) => member.status === "active" && member.role === "member").length ?? 0;
  const pageCount = Math.max(1, Math.ceil(history.length / pageSize));
  const currentPage = Math.min(page, pageCount);
  const pageRows = history.slice((currentPage - 1) * pageSize, currentPage * pageSize);

  function exportCsv() {
    const headings = ["Date", "Period", "Method", "Amount", "Status", "Receipt reference"];
    const rows = history.map((row) => [formatDate(row.date), row.period, row.method, row.amount, row.status, row.reference]);
    const csv = [headings, ...rows].map((row) => row.map((cell) => `"${cell.replaceAll('"', '""')}"`).join(",")).join("\r\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `ajoflow-${group?.inviteCode ?? "membership"}-contributions.csv`;
    anchor.click();
    URL.revokeObjectURL(url);
  }

  function renderOverdueNotice() {
    const overdue = summary?.overdueDues ?? [];
    if (overdue.length === 0) return null;
    const message = overdue.length === 1
      ? `Your ${money(koboToNaira(overdue[0]!.expectedAmountKobo))} contribution for ${formatDate(overdue[0]!.dueDate)} is overdue.`
      : `You have ${overdue.length} overdue contributions.`;
    return (
      <div className={styles.overdueNotice} role="status">
        <FiAlertCircle aria-hidden="true" />
        <p>{message} Contact your organizer if you’ve already paid.</p>
      </div>
    );
  }

  function renderTimeline() {
    if (mySlots.length === 0) {
      return <p className={styles.timelineEmpty}>Your organizer hasn’t assigned your payout position yet.</p>;
    }
    const firstPosition = mySlots[0]!.payoutPosition;
    const lastPosition = mySlots.at(-1)!.payoutPosition;
    // Members can see only their own payout slots, so turns before theirs are
    // shown without dates or status.
    const earlier = firstPosition - 1;
    return (
      <div className={styles.timelineBlock}>
        <span className={styles.timelineLabel}>Payout timeline (#1–#{lastPosition})</span>
        <ol className={styles.timeline}>
          {earlier > 0 && earlier <= 4 && Array.from({ length: earlier }, (_, index) => (
            <li className={styles.timelineSlot} key={`other-${index}`}>
              <span className={styles.timelineSlotHead}><strong>#{index + 1}</strong></span>
              <small>Another member’s turn</small>
            </li>
          ))}
          {earlier > 4 && (
            <li className={styles.timelineSlot} key="others">
              <span className={styles.timelineSlotHead}><strong>#1–#{earlier}</strong></span>
              <small>Other members’ turns</small>
            </li>
          )}
          {mySlots.map((slot) => (
            <li className={`${styles.timelineSlot} ${styles.timelineSlotMine}`} key={slot.id}>
              <span className={styles.timelineSlotHead}>
                <strong>#{slot.payoutPosition} · You</strong>
                <span className={styles.timelineSlotBadge}>{payoutStatusLabels[slot.status]}</span>
              </span>
              <small>{formatDate(slot.scheduledDate)} · {money(koboToNaira(slot.expectedAmountKobo))}</small>
            </li>
          ))}
        </ol>
      </div>
    );
  }

  const plan = data?.plan;
  const progress = summary && summary.totalExpected > 0 ? Math.min((summary.totalContributed / summary.totalExpected) * 100, 100) : 0;

  return (
    <WorkspaceShell activeSection="My Groups" breadcrumbDetail={group?.inviteCode}>
      <div className={styles.page}>
        <Link className={styles.backLink} href="/groups?tab=joined"><FiArrowLeft aria-hidden="true" />Back to My Groups</Link>

        {isLoading ? (
          <section className={styles.stateCard} aria-live="polite"><p>Loading your membership…</p></section>
        ) : loadError || !group || !data || !summary ? (
          <section className={styles.stateCard} role="alert">
            <FiInfo aria-hidden="true" />
            <h1>We couldn’t load this membership</h1>
            <p>{loadError || "Something went wrong while loading this group."}</p>
            <button className={styles.secondaryButton} onClick={() => void load()} type="button">Try again</button>
          </section>
        ) : (
          <>
            {renderOverdueNotice()}

            <section className={`${styles.card} ${styles.groupHeader}`}>
              <div className={styles.groupTitle}>
                <h1>{group.name}</h1>
                <span className={styles.codeChip}>{group.inviteCode}</span>
                <span className={`${styles.badge} ${styles.badgePaid}`}>{membership?.role === "organizer" ? "Co-organizer" : "Member"}</span>
                <span className={`${styles.badge} ${styles.badgeOutline}`}>{groupTypeLabels[group.groupType]} · {memberCount} {memberCount === 1 ? "member" : "members"}</span>
              </div>
              <p>
                {[
                  plan ? `Contribution: ${money(koboToNaira(plan.amountKobo))} / ${frequencyLabels[plan.frequency]}` : "No contribution plan yet",
                  group.createdBy ? `Organized by ${group.createdBy.fullName}` : null,
                  membership ? `Joined ${formatDate(membership.joinedAt)}` : null,
                ].filter(Boolean).join(" · ")}
              </p>
            </section>

            {group.business.settlementAccountNumber && (
              <section aria-labelledby="pay-to-title" className={styles.payTo}>
                <div>
                  <h2 id="pay-to-title">How to pay</h2>
                  <p>Transfer your contribution to this account, then tell your organizer so they can record it.</p>
                </div>
                <dl>
                  <div><dt>Bank</dt><dd>{group.business.settlementBankName || "—"}</dd></div>
                  <div><dt>Account number</dt><dd className={styles.accountNumber}>{group.business.settlementAccountNumber}</dd></div>
                  <div><dt>Account name</dt><dd>{group.business.settlementAccountName || group.business.name}</dd></div>
                </dl>
                <button className={styles.copyAccount} onClick={() => void navigator.clipboard?.writeText(group.business.settlementAccountNumber ?? "")} type="button"><FiCopy aria-hidden="true" />Copy number</button>
              </section>
            )}

            <section aria-label="Your membership summary" className={styles.metrics}>
              <article className={styles.card}>
                <span className={styles.metricLabel}>Total contributed</span>
                <strong className={styles.metricValue}>{money(summary.totalContributed)}</strong>
                <small className={styles.metricNote}>{summary.confirmedPayments} {summary.confirmedPayments === 1 ? "payment" : "payments"}</small>
              </article>
              <article className={styles.card}>
                <span className={styles.metricLabel}>Outstanding</span>
                <strong className={styles.metricValue}>{money(summary.outstanding)}</strong>
                {summary.overdueDues.length > 0
                  ? <span className={`${styles.badge} ${styles.badgeWarning} ${styles.metricBadge}`}>{summary.overdueDues.length} overdue {summary.overdueDues.length === 1 ? "due" : "dues"}</span>
                  : <small className={styles.metricNote}>Nothing overdue</small>}
              </article>
              <article className={styles.card}>
                <span className={styles.metricLabel}>Your payout position</span>
                <strong className={styles.metricValue}>{summary.payout ? `#${summary.payout.payoutPosition} · ${money(koboToNaira(summary.payout.expectedAmountKobo))}` : "Not scheduled"}</strong>
                <small className={styles.metricNote}>{summary.payout ? `${formatDate(summary.payout.scheduledDate)} · ${payoutStatusLabels[summary.payout.status]}` : "Your organizer will set this"}</small>
              </article>
              <article className={styles.card}>
                <span className={styles.metricLabel}>Confirmed receipts</span>
                <strong className={styles.metricValue}>{summary.confirmedPayments}</strong>
                <small className={styles.metricNote}>Verified by organizer</small>
              </article>
            </section>

            <section className={`${styles.card} ${styles.progressCard}`}>
              <div className={styles.progressHead}>
                <h2>Contributions so far</h2>
                <span>{money(summary.totalContributed)} of {money(summary.totalExpected)} contributed</span>
              </div>
              <span className={styles.progressTrack}><i style={{ width: `${progress}%` }} /></span>
              {renderTimeline()}
            </section>

            <section className={`${styles.card} ${styles.historyCard}`} aria-labelledby="history-title">
              <header className={styles.historyHead}>
                <h2 id="history-title">Contribution history &amp; receipts</h2>
                <button className={styles.secondaryButton} disabled={history.length === 0} onClick={exportCsv} type="button"><FiDownload aria-hidden="true" />Export CSV</button>
              </header>
              <div className={styles.tableScroll}>
                <table className={styles.historyTable}>
                  <thead>
                    <tr>
                      <th scope="col">Date</th>
                      <th scope="col">Period</th>
                      <th scope="col">Method</th>
                      <th className={styles.numeric} scope="col">Amount</th>
                      <th scope="col">Status</th>
                      <th scope="col">Receipt reference</th>
                    </tr>
                  </thead>
                  <tbody>
                    {pageRows.map((row) => (
                      <tr key={row.id}>
                        <td className={styles.dateCell}>{formatDate(row.date)}</td>
                        <td>{row.period}</td>
                        <td className={styles.mutedCell}>{row.method}</td>
                        <td className={styles.numeric}>{row.amount}</td>
                        <td><span className={`${styles.badge} ${statusClass(row.status)}`}>{row.status}</span></td>
                        <td className={row.reference === "—" ? styles.mutedCell : styles.referenceCell}>{row.reference}</td>
                      </tr>
                    ))}
                    {history.length === 0 && <tr><td className={styles.mutedCell} colSpan={6}>No dues or payments recorded for you yet.</td></tr>}
                  </tbody>
                </table>
              </div>
              {history.length > 0 && (
                <footer className={styles.historyFoot}>
                  <span>Showing {(currentPage - 1) * pageSize + 1}–{Math.min(currentPage * pageSize, history.length)} of {history.length} {history.length === 1 ? "record" : "records"}</span>
                  <div>
                    <button className={styles.secondaryButton} disabled={currentPage === 1} onClick={() => setPage(currentPage - 1)} type="button">Previous</button>
                    <button className={styles.secondaryButton} disabled={currentPage === pageCount} onClick={() => setPage(currentPage + 1)} type="button">Next</button>
                  </div>
                </footer>
              )}
            </section>
          </>
        )}
      </div>
    </WorkspaceShell>
  );
}
