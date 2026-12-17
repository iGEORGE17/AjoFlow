"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { FiCheckCircle, FiCreditCard, FiInfo, FiSearch } from "react-icons/fi";
import WorkspaceShell from "../workspace-shell";
import EmptyState from "../empty-state";
import styles from "./contributions.module.css";
import {
  formatDate,
  koboToNaira,
  loadWorkspaceData,
  type GroupData,
} from "../../lib/workspace-data";

type ContributionStatus = "Paid" | "Partially Paid" | "Pending" | "Overdue";
type ContributionRecord = {
  id: string;
  member: string;
  group: string;
  expected: number;
  paid: number;
  balance: number;
  dueDate: string;
  status: ContributionStatus;
  receiptId?: string;
};
type FilterStatus = "All Records" | "Paid" | "Pending" | "Overdue";

const money = (amount: number) => new Intl.NumberFormat("en-NG", {
  style: "currency",
  currency: "NGN",
  maximumFractionDigits: 0,
}).format(amount);

function StatusBadge({ status }: { status: ContributionStatus }) {
  const className = status === "Paid" ? styles.statusPaid : status === "Overdue" ? styles.statusOverdue : status === "Pending" ? styles.statusPending : styles.statusPartial;
  return <span className={`${styles.statusBadge} ${className}`}>{status === "Paid" ? <FiCheckCircle aria-hidden="true" /> : <FiInfo aria-hidden="true" />}{status}</span>;
}

function Contributions() {
  const [workspaceData, setWorkspaceData] = useState<GroupData[] | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [activeFilter, setActiveFilter] = useState<FilterStatus>("All Records");
  const [searchQuery, setSearchQuery] = useState("");

  const refreshWorkspaceData = useCallback(async () => {
    setIsLoading(true);
    setLoadError("");
    try {
      setWorkspaceData(await loadWorkspaceData());
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : "Unable to load contributions.");
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshWorkspaceData();
  }, [refreshWorkspaceData]);

  const dues = useMemo(() => (workspaceData ?? []).flatMap((data) => data.dues), [workspaceData]);
  const contributions = useMemo(
    () => (workspaceData ?? []).flatMap((data) => data.contributions.filter((record) => record.status === "confirmed")),
    [workspaceData],
  );
  const records = useMemo(() => {
    const dueIds = new Set(dues.map((due) => due.id));
    const dueRecords: ContributionRecord[] = dues.map((due) => {
      const relatedContributions = contributions.filter((record) => record.due?.id === due.id);
      const paid = relatedContributions.reduce((sum, record) => sum + koboToNaira(record.amountKobo), 0);
      const expected = koboToNaira(due.expectedAmountKobo);
      const balance = Math.max(expected - paid, 0);
      const status: ContributionStatus = balance === 0
        ? "Paid"
        : due.status === "overdue" || due.dueDate < new Date().toISOString().slice(0, 10)
          ? "Overdue"
          : paid > 0
            ? "Partially Paid"
            : "Pending";
      return {
        id: due.id,
        member: due.member.fullName,
        group: due.group.name,
        expected,
        paid,
        balance,
        dueDate: formatDate(due.dueDate),
        status,
        receiptId: relatedContributions.at(-1)?.reference ?? undefined,
      };
    });
    const unlinkedRecords: ContributionRecord[] = contributions
      .filter((record) => !record.due || !dueIds.has(record.due.id))
      .map((record) => ({
        id: record.id,
        member: record.member.fullName,
        group: record.group.name,
        expected: koboToNaira(record.amountKobo),
        paid: koboToNaira(record.amountKobo),
        balance: 0,
        dueDate: formatDate(record.recordedAt),
        status: "Paid",
        receiptId: record.reference ?? undefined,
      }));
    return [...dueRecords, ...unlinkedRecords];
  }, [dues, contributions]);

  const filteredRecords = useMemo(() => {
    const query = searchQuery.trim().toLocaleLowerCase();
    return records.filter((record) => {
      const matchesQuery = !query || `${record.member} ${record.group} ${record.status}`.toLocaleLowerCase().includes(query);
      const matchesStatus = activeFilter === "All Records"
        || record.status === activeFilter
        || (activeFilter === "Pending" && record.status === "Partially Paid");
      return matchesQuery && matchesStatus;
    });
  }, [records, searchQuery, activeFilter]);
  const expectedTotal = dues
    .filter((due) => due.status !== "waived" && due.status !== "cancelled")
    .reduce((sum, due) => sum + koboToNaira(due.expectedAmountKobo), 0);
  const paidTotal = contributions.reduce((sum, record) => sum + koboToNaira(record.amountKobo), 0);
  const outstandingTotal = records.reduce((sum, record) => sum + record.balance, 0);
  const overdueTotal = records
    .filter((record) => record.status === "Overdue")
    .reduce((sum, record) => sum + record.balance, 0);
  const groupOptions = [...new Set((workspaceData ?? []).map((item) => item.group.name))];

  return (
    <WorkspaceShell activeSection="Contributions" onSearchChange={setSearchQuery} searchPlaceholder="Search groups, members..." searchValue={searchQuery}>
      {(isLoading || loadError || records.length > 0) && <section className={styles.pageHeading}>
        <div><h1>Contribution Tracking</h1><p>Contribution dues and confirmed payments from your groups.</p></div>
      </section>}
      {isLoading ? <p role="status">Loading contributions…</p> : loadError ? (
        <section className={styles.emptyState} role="alert"><h2>Contributions could not be loaded</h2><p>{loadError}</p><button className={styles.primaryButton} onClick={() => void refreshWorkspaceData()} type="button">Try again</button></section>
      ) : records.length === 0 ? <EmptyState
        icon={<FiCreditCard aria-hidden="true" />}
        title="No contribution records yet"
        description="Contribution dues and confirmed payments will appear here when your groups have activity."
      /> : <>
        <section className={styles.summaryGrid} aria-label="Contribution summary">
          <article><span>Expected</span><strong>{money(expectedTotal)}</strong></article>
          <article><span>Paid &amp; Confirmed</span><strong className={styles.paidValue}>{money(paidTotal)}</strong></article>
          <article><span>Outstanding</span><strong className={styles.outstandingValue}>{money(outstandingTotal)}</strong></article>
          <article><span>Overdue</span><strong className={styles.overdueValue}>{money(overdueTotal)}</strong></article>
        </section>
        <section className={styles.tableSection} aria-label="Contribution records">
          <div className={styles.tableControls}>
            <div className={styles.filterTabs} role="group" aria-label="Filter contribution records">
              {(["All Records", "Paid", "Pending", "Overdue"] as FilterStatus[]).map((filter) => <button aria-pressed={activeFilter === filter} className={activeFilter === filter ? styles.tabActive : ""} key={filter} onClick={() => setActiveFilter(filter)} type="button">{filter}</button>)}
            </div>
            <label className={styles.inlineSearch}><FiSearch aria-hidden="true" /><input aria-label="Search contribution records" onChange={(event) => setSearchQuery(event.currentTarget.value)} placeholder="Search records" value={searchQuery} /></label>
          </div>
          <div className={styles.tableCard}>
            <div className={styles.tableScroll}>
              <table className={styles.contributionTable}>
                <thead><tr><th scope="col">Member</th><th scope="col">Group</th><th className={styles.numeric} scope="col">Expected</th><th className={styles.numeric} scope="col">Amount Paid</th><th className={styles.numeric} scope="col">Balance</th><th scope="col">Due Date</th><th scope="col">Status</th><th scope="col">Receipt</th></tr></thead>
                <tbody>{filteredRecords.map((record) => <tr key={record.id}>
                  <td className={styles.memberName}>{record.member}</td><td>{record.group}</td>
                  <td className={styles.numeric}>{money(record.expected)}</td><td className={styles.numeric}>{money(record.paid)}</td><td className={`${styles.numeric} ${record.balance ? styles.balanceDue : styles.balanceClear}`}>{money(record.balance)}</td>
                  <td>{record.dueDate}</td><td><StatusBadge status={record.status} /></td><td>{record.receiptId ?? "—"}</td>
                </tr>)}
                {!filteredRecords.length && <tr><td className={styles.emptyCell} colSpan={8}>No contribution records match these filters.</td></tr>}</tbody>
              </table>
            </div>
            <footer className={styles.tableFooter}><span>Showing {filteredRecords.length} of {records.length} records</span><span>{groupOptions.length} groups · Amounts shown in NGN</span></footer>
          </div>
        </section>
      </>}
    </WorkspaceShell>
  );
}

export default Contributions;
