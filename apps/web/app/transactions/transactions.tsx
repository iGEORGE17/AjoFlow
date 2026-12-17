"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  FiCheckCircle,
  FiDownload,
  FiFileText,
  FiInfo,
  FiSearch,
  FiX,
} from "react-icons/fi";
import WorkspaceShell from "../workspace-shell";
import EmptyState from "../empty-state";
import styles from "./transactions.module.css";
import {
  formatDate,
  koboToNaira,
  loadWorkspaceData,
  type GroupData,
} from "../../lib/workspace-data";

type TransactionType = "Contribution" | "Payout";
type TransactionStatus = "Confirmed" | "Disbursed";
type Transaction = {
  id: string;
  date: string;
  group: string;
  member: string;
  type: TransactionType;
  amount: number;
  status: TransactionStatus;
  method: string;
  reference: string;
  recordedBy: string;
  timestamp: string;
};
type DateFilter = "Last 30 days" | "Last 90 days" | "This year";

const money = (amount: number) => new Intl.NumberFormat("en-NG", {
  style: "currency",
  currency: "NGN",
  maximumFractionDigits: 0,
}).format(amount);

function TransactionStatusBadge({ status }: { status: TransactionStatus }) {
  return <span className={`${styles.statusBadge} ${styles.statusComplete}`}><FiCheckCircle aria-hidden="true" />{status}</span>;
}

function escapeCsv(value: string) {
  return `"${value.replaceAll('"', '""')}"`;
}

function Transactions() {
  const [workspaceData, setWorkspaceData] = useState<GroupData[] | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [dateFilter, setDateFilter] = useState<DateFilter>("Last 30 days");
  const [groupFilter, setGroupFilter] = useState("All Groups");
  const [typeFilter, setTypeFilter] = useState("All Types");
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedId, setSelectedId] = useState("");
  const [notice, setNotice] = useState("");

  const refreshWorkspaceData = useCallback(async () => {
    setIsLoading(true);
    setLoadError("");
    try {
      setWorkspaceData(await loadWorkspaceData());
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : "Unable to load transactions.");
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshWorkspaceData();
  }, [refreshWorkspaceData]);

  const groups = useMemo(
    () => (workspaceData ?? []).map(({ group }) => group.name),
    [workspaceData],
  );
  const transactions = useMemo(() => {
    const contributions = (workspaceData ?? []).flatMap(({ contributions: records }) =>
      records.filter((record) => record.status === "confirmed").map((record) => ({
        id: record.reference ?? record.id,
        date: record.recordedAt.slice(0, 10),
        group: record.group.name,
        member: record.member.fullName,
        type: "Contribution" as const,
        amount: koboToNaira(record.amountKobo),
        status: "Confirmed" as const,
        method: record.paymentMethod.replaceAll("_", " "),
        reference: record.reference ?? "Not provided",
        recordedBy: "Not provided",
        timestamp: new Date(record.recordedAt).toLocaleString("en-NG"),
      })),
    );
    const payouts = (workspaceData ?? []).flatMap(({ payoutRecords }) =>
      payoutRecords.map((record) => ({
        id: record.reference ?? record.id,
        date: record.paymentDate.slice(0, 10),
        group: record.schedule.group.name,
        member: record.schedule.member.fullName,
        type: "Payout" as const,
        amount: koboToNaira(record.amountKobo),
        status: "Disbursed" as const,
        method: record.paymentMethod.replaceAll("_", " "),
        reference: record.reference ?? "Not provided",
        recordedBy: record.recordedBy.fullName,
        timestamp: new Date(record.paymentDate).toLocaleString("en-NG"),
      })),
    );
    return [...contributions, ...payouts].sort((left, right) =>
      right.date.localeCompare(left.date),
    );
  }, [workspaceData]);

  const filteredTransactions = useMemo(() => {
    const query = searchQuery.trim().toLocaleLowerCase();
    const now = new Date();
    const days = dateFilter === "Last 30 days" ? 30 : dateFilter === "Last 90 days" ? 90 : null;
    const cutoff = days === null ? null : new Date(now.getTime() - days * 24 * 60 * 60 * 1000);
    return transactions.filter((transaction) => {
      const transactionDate = new Date(`${transaction.date}T12:00:00`);
      const withinDateRange = cutoff
        ? transactionDate >= cutoff && transactionDate <= now
        : transactionDate.getFullYear() === now.getFullYear();
      const matchesGroup = groupFilter === "All Groups" || transaction.group === groupFilter;
      const matchesType = typeFilter === "All Types" || transaction.type === typeFilter;
      const matchesSearch = !query || `${transaction.id} ${transaction.member} ${transaction.group} ${transaction.type} ${transaction.status} ${transaction.reference}`.toLocaleLowerCase().includes(query);
      return withinDateRange && matchesGroup && matchesType && matchesSearch;
    });
  }, [transactions, dateFilter, groupFilter, typeFilter, searchQuery]);
  const selectedTransaction = filteredTransactions.find((transaction) => transaction.id === selectedId) ?? filteredTransactions[0] ?? null;

  function exportCsv() {
    const headings = ["Transaction ID", "Date", "Group", "Member", "Type", "Amount (NGN)", "Status", "Method", "Reference"];
    const rows = filteredTransactions.map((transaction) => [
      transaction.id,
      transaction.date,
      transaction.group,
      transaction.member,
      transaction.type,
      String(transaction.amount),
      transaction.status,
      transaction.method,
      transaction.reference,
    ]);
    const csv = [headings, ...rows].map((row) => row.map(escapeCsv).join(",")).join("\r\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "ajoflow-transactions.csv";
    anchor.click();
    URL.revokeObjectURL(url);
    setNotice(`Exported ${filteredTransactions.length} transaction${filteredTransactions.length === 1 ? "" : "s"} to CSV.`);
  }

  return (
    <WorkspaceShell activeSection="Transactions" onSearchChange={setSearchQuery} searchPlaceholder="Search transactions..." searchValue={searchQuery}>
      {notice && <div className={styles.notice} role="status"><span>{notice}</span><button aria-label="Dismiss message" onClick={() => setNotice("")} type="button"><FiX aria-hidden="true" /></button></div>}
      {(isLoading || loadError || transactions.length > 0) && <section className={styles.pageHeading}>
        <div><h1>Transaction Ledger</h1><p>Confirmed contributions and organizer-recorded payouts.</p></div>
        {!isLoading && !loadError && transactions.length > 0 && <button className={styles.exportButton} onClick={exportCsv} type="button"><FiDownload aria-hidden="true" /><span>Export CSV</span></button>}
      </section>}

      {isLoading ? <p role="status">Loading transactions…</p> : loadError ? (
        <section role="alert" className={styles.emptyState}><h2>Transactions could not be loaded</h2><p>{loadError}</p><button className={styles.exportButton} onClick={() => void refreshWorkspaceData()} type="button">Try again</button></section>
      ) : transactions.length === 0 ? <EmptyState
        icon={<FiFileText aria-hidden="true" />}
        title="Your transaction ledger is empty"
        description="Confirmed contributions and recorded payouts will appear here with their audit details."
        primaryAction={<Link className={styles.emptyPrimary} href="/contributions">View contributions</Link>}
        secondaryAction={<Link className={styles.emptySecondary} href="/payouts">View payouts</Link>}
      /> : <>
        <section className={styles.filters} aria-label="Transaction filters">
          <label><span>Date range</span><select onChange={(event) => setDateFilter(event.currentTarget.value as DateFilter)} value={dateFilter}><option>Last 30 days</option><option>Last 90 days</option><option>This year</option></select></label>
          <label><span>Group</span><select onChange={(event) => setGroupFilter(event.currentTarget.value)} value={groupFilter}><option>All Groups</option>{groups.map((group) => <option key={group}>{group}</option>)}</select></label>
          <label><span>Type</span><select onChange={(event) => setTypeFilter(event.currentTarget.value)} value={typeFilter}><option>All Types</option><option>Contribution</option><option>Payout</option></select></label>
          <label className={styles.inlineSearch}><FiSearch aria-hidden="true" /><input aria-label="Search transaction ledger" onChange={(event) => setSearchQuery(event.currentTarget.value)} placeholder="Search transactions" value={searchQuery} /></label>
        </section>
        <section className={styles.ledgerLayout} aria-label="Transaction ledger and audit detail">
          <div className={styles.tableCard}>
            <div className={styles.tableHeading}><div><h2>All transactions</h2><p>{filteredTransactions.length} shown</p></div><span>{filteredTransactions.length} results</span></div>
            {filteredTransactions.length ? <div className={styles.tableScroll}><table className={styles.transactionTable}>
              <thead><tr><th scope="col">Transaction ID</th><th scope="col">Date</th><th scope="col">Group</th><th scope="col">Member</th><th scope="col">Type</th><th className={styles.numeric} scope="col">Amount</th><th scope="col">Status</th></tr></thead>
              <tbody>{filteredTransactions.map((transaction) => <tr className={selectedTransaction?.id === transaction.id ? styles.selectedRow : ""} key={`${transaction.type}-${transaction.id}`}>
                <td><button aria-label={`View audit details for ${transaction.id}`} className={styles.transactionLink} onClick={() => setSelectedId(transaction.id)} type="button">{transaction.id}</button></td>
                <td>{formatDate(transaction.date)}</td><td>{transaction.group}</td><td className={styles.memberCell}>{transaction.member}</td><td><span className={transaction.type === "Payout" ? styles.payoutType : styles.contributionType}>{transaction.type}</span></td><td className={styles.numeric}>{money(transaction.amount)}</td><td><TransactionStatusBadge status={transaction.status} /></td>
              </tr>)}</tbody>
            </table></div> : <div className={styles.emptyState}><span><FiSearch aria-hidden="true" /></span><h3>No transactions found</h3><p>Try changing the date range, group, type, or search terms.</p></div>}
            <footer className={styles.tableFooter}><span>Showing {filteredTransactions.length} of {transactions.length} transactions</span><span>Amounts shown in NGN</span></footer>
          </div>
          {selectedTransaction && <aside className={styles.auditCard} aria-labelledby="audit-title">
            <header className={styles.auditHeader}><span className={styles.auditIcon}><FiFileText aria-hidden="true" /></span><div><h2 id="audit-title">Audit Detail</h2><small>{selectedTransaction.id}</small></div><TransactionStatusBadge status={selectedTransaction.status} /></header>
            <div className={styles.auditAmount}><span>{selectedTransaction.type === "Payout" ? "Payout Amount" : "Contribution Amount"}</span><strong>{money(selectedTransaction.amount)}</strong></div>
            <dl className={styles.auditList}>
              <div><dt>Member</dt><dd>{selectedTransaction.member}</dd></div><div><dt>Group</dt><dd>{selectedTransaction.group}</dd></div><div><dt>Type</dt><dd>{selectedTransaction.type}</dd></div><div><dt>Method</dt><dd>{selectedTransaction.method}</dd></div><div><dt>Reference</dt><dd>{selectedTransaction.reference}</dd></div><div><dt>Recorded by</dt><dd>{selectedTransaction.recordedBy}</dd></div><div><dt>Timestamp</dt><dd>{selectedTransaction.timestamp}</dd></div>
            </dl>
            <button className={styles.receiptButton} onClick={() => window.print()} type="button"><FiDownload aria-hidden="true" />Print / Save as PDF</button>
          </aside>}
        </section>
      </>}
    </WorkspaceShell>
  );
}

export default Transactions;
