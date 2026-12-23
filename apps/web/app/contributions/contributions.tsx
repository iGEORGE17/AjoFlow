"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { FiCheckCircle, FiClock, FiCreditCard, FiInfo, FiPlus, FiRotateCcw, FiSearch, FiX } from "react-icons/fi";
import WorkspaceShell from "../workspace-shell";
import EmptyState from "../empty-state";
import RecordPaymentDialog, { type RecordPaymentTarget } from "./record-payment-dialog";
import styles from "./contributions.module.css";
import { money } from "../../lib/membership";
import { canRecord, canReverse, loadBusinessRoles, reverseContribution, type BusinessRole } from "../../lib/money-actions";
import {
  formatDate,
  hasFallenDue,
  koboToNaira,
  loadWorkspaceData,
  todayInLagos,
  type ApiContribution,
  type GroupData,
} from "../../lib/workspace-data";

type ContributionStatus = "Paid" | "Partially Paid" | "Pending" | "Overdue" | "Upcoming";
type DueRow = {
  id: string;
  groupId: string;
  memberUserId: string;
  member: string;
  group: string;
  expected: number;
  paid: number;
  balance: number;
  dueDate: string;
  fallenDue: boolean;
  status: ContributionStatus;
  canRecord: boolean;
};
type FilterStatus = "All Records" | "Paid" | "Pending" | "Overdue" | "Upcoming";
const FILTERS: FilterStatus[] = ["All Records", "Paid", "Pending", "Overdue", "Upcoming"];
const methodLabels: Record<ApiContribution["paymentMethod"], string> = { cash: "Cash", bank_transfer: "Bank transfer", other: "Other" };

function StatusBadge({ status }: { status: ContributionStatus }) {
  const className = status === "Paid" ? styles.statusPaid
    : status === "Overdue" ? styles.statusOverdue
      : status === "Upcoming" ? styles.statusUpcoming
        : status === "Pending" ? styles.statusPending : styles.statusPartial;
  const icon = status === "Paid" ? <FiCheckCircle aria-hidden="true" /> : status === "Upcoming" ? <FiClock aria-hidden="true" /> : <FiInfo aria-hidden="true" />;
  return <span className={`${styles.statusBadge} ${className}`}>{icon}{status}</span>;
}

/** Reads `?record=1&groupId=&memberId=` once, then removes it from the address bar. */
function takeRecordTarget(): RecordPaymentTarget | null {
  const params = new URLSearchParams(window.location.search);
  if (params.get("record") !== "1") return null;
  window.history.replaceState(null, "", window.location.pathname);
  return { groupId: params.get("groupId") ?? undefined, memberUserId: params.get("memberId") ?? undefined };
}

function Contributions() {
  const [workspaceData, setWorkspaceData] = useState<GroupData[] | null>(null);
  const [roles, setRoles] = useState<Map<string, BusinessRole>>(new Map());
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [activeFilter, setActiveFilter] = useState<FilterStatus>("All Records");
  const [searchQuery, setSearchQuery] = useState("");
  const [notice, setNotice] = useState("");
  const [recordTarget, setRecordTarget] = useState<RecordPaymentTarget | null>(null);
  const [reversing, setReversing] = useState<ApiContribution | null>(null);
  const [reverseReason, setReverseReason] = useState("");
  const [reverseError, setReverseError] = useState("");
  const [reverseSaving, setReverseSaving] = useState(false);

  const refreshWorkspaceData = useCallback(async (quiet = false) => {
    if (!quiet) setIsLoading(true);
    setLoadError("");
    try {
      const [data, businessRoles] = await Promise.all([loadWorkspaceData(), loadBusinessRoles()]);
      setWorkspaceData(data);
      setRoles(businessRoles);
      const target = takeRecordTarget();
      if (target) setRecordTarget(target);
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : "Unable to load contributions.");
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    // Loading on mount; the state updates happen after the requests resolve.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void refreshWorkspaceData();
  }, [refreshWorkspaceData]);

  const roleFor = useCallback((data: GroupData) => roles.get(data.group.business.id), [roles]);
  const recordableGroups = useMemo(
    () => (workspaceData ?? []).filter((data) => canRecord(roleFor(data)) && data.group.status !== "archived"),
    [workspaceData, roleFor],
  );

  const dueRows = useMemo<DueRow[]>(() => {
    const today = todayInLagos();
    return (workspaceData ?? []).flatMap((data) => {
      const paidByDue = new Map<string, number>();
      for (const record of data.contributions) {
        if (record.status === "confirmed" && record.due) paidByDue.set(record.due.id, (paidByDue.get(record.due.id) ?? 0) + koboToNaira(record.amountKobo));
      }
      const recordable = canRecord(roleFor(data));
      return data.dues
        .filter((due) => due.status !== "waived" && due.status !== "cancelled")
        .map((due) => {
          const paid = paidByDue.get(due.id) ?? 0;
          const expected = koboToNaira(due.expectedAmountKobo);
          const balance = Math.max(expected - paid, 0);
          const fallenDue = hasFallenDue(due, today);
          const status: ContributionStatus = balance === 0 ? "Paid"
            : !fallenDue ? "Upcoming"
              : due.status === "overdue" ? "Overdue"
                : paid > 0 ? "Partially Paid" : "Pending";
          return {
            id: due.id,
            groupId: data.group.id,
            memberUserId: due.member.id,
            member: due.member.fullName,
            group: due.group.name,
            expected,
            paid,
            balance,
            dueDate: due.dueDate,
            fallenDue,
            status,
            canRecord: recordable && balance > 0,
          };
        });
    })
      // What has fallen due comes first, newest first; upcoming dues follow, soonest first.
      .sort((left, right) =>
        Number(right.fallenDue) - Number(left.fallenDue)
        || (left.fallenDue ? right.dueDate.localeCompare(left.dueDate) : left.dueDate.localeCompare(right.dueDate))
        || left.member.localeCompare(right.member));
  }, [workspaceData, roleFor]);

  const payments = useMemo(
    () => (workspaceData ?? [])
      .flatMap((data) => data.contributions.map((record) => ({ record, reversible: record.status === "confirmed" && canReverse(roleFor(data)) })))
      .sort((left, right) => right.record.recordedAt.localeCompare(left.record.recordedAt)),
    [workspaceData, roleFor],
  );

  const query = searchQuery.trim().toLocaleLowerCase();
  const filteredRows = dueRows.filter((row) => {
    const matchesQuery = !query || `${row.member} ${row.group} ${row.status}`.toLocaleLowerCase().includes(query);
    const matchesStatus = activeFilter === "All Records"
      || row.status === activeFilter
      || (activeFilter === "Pending" && row.status === "Partially Paid");
    return matchesQuery && matchesStatus;
  });
  const filteredPayments = payments.filter(({ record }) =>
    !query || `${record.member.fullName} ${record.group.name} ${record.reference ?? ""}`.toLocaleLowerCase().includes(query));

  // Totals cover what has fallen due; upcoming dues aren't owed yet.
  const dueNow = dueRows.filter((row) => row.fallenDue);
  const expectedTotal = dueNow.reduce((sum, row) => sum + row.expected, 0);
  const paidTotal = payments.filter(({ record }) => record.status === "confirmed").reduce((sum, { record }) => sum + koboToNaira(record.amountKobo), 0);
  const outstandingTotal = dueNow.reduce((sum, row) => sum + row.balance, 0);
  const overdueTotal = dueNow.filter((row) => row.status === "Overdue").reduce((sum, row) => sum + row.balance, 0);
  const groupCount = (workspaceData ?? []).length;
  const hasRecords = dueRows.length > 0 || payments.length > 0;

  function recorded(message: string) {
    setRecordTarget(null);
    setNotice(message);
    void refreshWorkspaceData(true);
  }

  function openReverse(record: ApiContribution) {
    setReversing(record);
    setReverseReason("");
    setReverseError("");
  }

  async function confirmReverse() {
    if (!reversing) return;
    setReverseSaving(true);
    setReverseError("");
    try {
      await reverseContribution(reversing.id, reverseReason.trim());
      setNotice(`${money(koboToNaira(reversing.amountKobo))} from ${reversing.member.fullName} reversed. It no longer counts towards their dues.`);
      setReversing(null);
      void refreshWorkspaceData(true);
    } catch (error) {
      setReverseError(error instanceof Error ? error.message : "The payment couldn’t be reversed.");
    } finally {
      setReverseSaving(false);
    }
  }

  const recordButton = recordableGroups.length > 0
    ? <button aria-label="Record payment" className={styles.headerAction} onClick={() => setRecordTarget({})} type="button"><FiPlus aria-hidden="true" /><span>Record payment</span></button>
    : undefined;

  return (
    <WorkspaceShell activeSection="Contributions" headerAction={recordButton} onSearchChange={setSearchQuery} searchPlaceholder="Search groups, members..." searchValue={searchQuery}>
      {notice && <div className={styles.notice} role="status"><span>{notice}</span><button aria-label="Dismiss message" onClick={() => setNotice("")} type="button"><FiX aria-hidden="true" /></button></div>}
      {(isLoading || loadError || hasRecords) && <section className={styles.pageHeading}>
        <div><h1>Contribution Tracking</h1><p>What each member owes, and the payments recorded against it.</p></div>
      </section>}
      {isLoading ? <p role="status">Loading contributions…</p> : loadError ? (
        <section className={styles.emptyState} role="alert"><h2>Contributions could not be loaded</h2><p>{loadError}</p><button className={styles.primaryButton} onClick={() => void refreshWorkspaceData()} type="button">Try again</button></section>
      ) : !hasRecords ? <EmptyState
        icon={<FiCreditCard aria-hidden="true" />}
        title="No contribution records yet"
        description="Dues appear here when a circle has a contribution plan and members. Record payments as members pay."
        primaryAction={recordableGroups.length > 0 ? <button className={styles.primaryButton} onClick={() => setRecordTarget({})} type="button"><FiPlus aria-hidden="true" />Record a payment</button> : undefined}
      /> : <>
        <section className={styles.summaryGrid} aria-label="Contribution summary">
          <article><span>Expected so far</span><strong>{money(expectedTotal)}</strong></article>
          <article><span>Paid &amp; Confirmed</span><strong className={styles.paidValue}>{money(paidTotal)}</strong></article>
          <article><span>Outstanding</span><strong className={styles.outstandingValue}>{money(outstandingTotal)}</strong></article>
          <article><span>Overdue</span><strong className={styles.overdueValue}>{money(overdueTotal)}</strong></article>
        </section>
        <section className={styles.tableSection} aria-labelledby="dues-title">
          <h2 className={styles.sectionTitle} id="dues-title">Dues</h2>
          <div className={styles.tableControls}>
            <div className={styles.filterTabs} role="group" aria-label="Filter dues">
              {FILTERS.map((filter) => <button aria-pressed={activeFilter === filter} className={activeFilter === filter ? styles.tabActive : ""} key={filter} onClick={() => setActiveFilter(filter)} type="button">{filter}</button>)}
            </div>
            <label className={styles.inlineSearch}><FiSearch aria-hidden="true" /><input aria-label="Search contribution records" onChange={(event) => setSearchQuery(event.currentTarget.value)} placeholder="Search records" value={searchQuery} /></label>
          </div>
          <div className={styles.tableCard}>
            <div className={styles.tableScroll}>
              <table className={styles.contributionTable}>
                <thead><tr><th scope="col">Member</th><th scope="col">Group</th><th className={styles.numeric} scope="col">Expected</th><th className={styles.numeric} scope="col">Amount Paid</th><th className={styles.numeric} scope="col">Balance</th><th scope="col">Due Date</th><th scope="col">Status</th><th scope="col"><span className={styles.visuallyHidden}>Actions</span></th></tr></thead>
                <tbody>{filteredRows.map((row) => <tr key={row.id}>
                  <td className={styles.memberName}>{row.member}</td><td>{row.group}</td>
                  <td className={styles.numeric}>{money(row.expected)}</td><td className={styles.numeric}>{money(row.paid)}</td><td className={`${styles.numeric} ${row.balance && row.fallenDue ? styles.balanceDue : styles.balanceClear}`}>{money(row.balance)}</td>
                  <td>{formatDate(row.dueDate)}</td><td><StatusBadge status={row.status} /></td>
                  <td>{row.canRecord && <button aria-label={`Record a payment from ${row.member} for ${formatDate(row.dueDate)}`} className={styles.rowAction} onClick={() => setRecordTarget({ groupId: row.groupId, memberUserId: row.memberUserId, dueId: row.id })} type="button">Record</button>}</td>
                </tr>)}
                {!filteredRows.length && <tr><td className={styles.emptyCell} colSpan={8}>No dues match these filters.</td></tr>}</tbody>
              </table>
            </div>
            <footer className={styles.tableFooter}><span>Showing {filteredRows.length} of {dueRows.length} dues</span><span>{groupCount} groups · Amounts shown in NGN</span></footer>
          </div>
        </section>
        <section className={styles.tableSection} aria-labelledby="payments-title">
          <h2 className={styles.sectionTitle} id="payments-title">Recorded payments</h2>
          <div className={styles.tableCard}>
            <div className={styles.tableScroll}>
              <table className={styles.contributionTable}>
                <thead><tr><th scope="col">Date</th><th scope="col">Member</th><th scope="col">Group</th><th className={styles.numeric} scope="col">Amount</th><th scope="col">Method</th><th scope="col">Reference</th><th scope="col">Status</th><th scope="col"><span className={styles.visuallyHidden}>Actions</span></th></tr></thead>
                <tbody>{filteredPayments.map(({ record, reversible }) => <tr className={record.status === "reversed" ? styles.reversedRow : undefined} key={record.id}>
                  <td>{formatDate(record.recordedAt)}</td><td className={styles.memberName}>{record.member.fullName}</td><td>{record.group.name}</td>
                  <td className={styles.numeric}>{money(koboToNaira(record.amountKobo))}</td><td>{methodLabels[record.paymentMethod]}</td><td>{record.reference ?? "—"}</td>
                  <td>{record.status === "reversed" ? <span className={`${styles.statusBadge} ${styles.statusReversed}`}><FiRotateCcw aria-hidden="true" />Reversed</span> : <span className={`${styles.statusBadge} ${styles.statusPaid}`}><FiCheckCircle aria-hidden="true" />Confirmed</span>}</td>
                  <td>{reversible && <button aria-label={`Reverse ${money(koboToNaira(record.amountKobo))} from ${record.member.fullName}`} className={`${styles.rowAction} ${styles.rowActionDanger}`} onClick={() => openReverse(record)} type="button">Reverse</button>}</td>
                </tr>)}
                {!filteredPayments.length && <tr><td className={styles.emptyCell} colSpan={8}>{payments.length ? "No payments match this search." : "No payments recorded yet."}</td></tr>}</tbody>
              </table>
            </div>
            <footer className={styles.tableFooter}><span>Showing {filteredPayments.length} of {payments.length} payments</span><span>Reversed payments stay listed for the record</span></footer>
          </div>
        </section>
      </>}

      {recordTarget && recordableGroups.length > 0 && <RecordPaymentDialog groups={recordableGroups} onClose={() => setRecordTarget(null)} onRecorded={recorded} target={recordTarget} />}

      {reversing && <div className={styles.modalBackdrop} onMouseDown={(event) => { if (event.target === event.currentTarget && !reverseSaving) setReversing(null); }}>
        <section aria-labelledby="reverse-title" aria-modal="true" className={`${styles.modal} ${styles.modalSmall}`} role="dialog">
          <header className={styles.modalHeader}>
            <div><span className={styles.modalEyebrow}>Reverse payment</span><h2 id="reverse-title">Reverse {money(koboToNaira(reversing.amountKobo))} from {reversing.member.fullName}?</h2><p>Use this when a payment was recorded by mistake or bounced. It stays in the history, marked reversed, and stops counting towards their dues.</p></div>
            <button aria-label="Close" disabled={reverseSaving} onClick={() => setReversing(null)} type="button"><FiX aria-hidden="true" /></button>
          </header>
          <div className={styles.recordForm}>
            <div className={styles.formGrid}>
              <label className={styles.wide}><span>Reason <small>(optional)</small></span><input autoFocus maxLength={300} onChange={(event) => setReverseReason(event.currentTarget.value)} placeholder="e.g. Transfer was returned by the bank" value={reverseReason} /></label>
            </div>
            {reverseError && <p className={styles.formError} role="alert">{reverseError}</p>}
            <div className={styles.modalActions}>
              <button className={styles.cancelButton} disabled={reverseSaving} onClick={() => setReversing(null)} type="button">Keep payment</button>
              <button className={styles.dangerButton} disabled={reverseSaving} onClick={() => void confirmReverse()} type="button">{reverseSaving ? "Reversing…" : "Reverse payment"}</button>
            </div>
          </div>
        </section>
      </div>}
    </WorkspaceShell>
  );
}

export default Contributions;
