"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { FiDownload, FiFileText, FiInfo, FiX } from "react-icons/fi";
import WorkspaceShell from "../workspace-shell";
import EmptyState from "../empty-state";
import styles from "./reports.module.css";
import {
  formatDate,
  hasFallenDue,
  koboToNaira,
  loadWorkspaceData,
  type GroupData,
} from "../../lib/workspace-data";

type ReportCategory = "Contribution Reports" | "Outstanding" | "Payout Reports" | "Member Statements" | "Group Performance";
type ReportPeriod = "Last 30 days" | "Last 90 days" | "This year";
type MemberStatement = { id: string; name: string; group: string; contributed: number; outstanding: number };

const categories: ReportCategory[] = ["Contribution Reports", "Outstanding", "Payout Reports", "Member Statements", "Group Performance"];
const money = (amount: number) => new Intl.NumberFormat("en-NG", {
  style: "currency",
  currency: "NGN",
  maximumFractionDigits: 0,
}).format(amount);

function Reports() {
  const [workspaceData, setWorkspaceData] = useState<GroupData[] | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [category, setCategory] = useState<ReportCategory>("Contribution Reports");
  const [period, setPeriod] = useState<ReportPeriod>("Last 30 days");
  const [notice, setNotice] = useState("");

  const refreshWorkspaceData = useCallback(async () => {
    setIsLoading(true);
    setLoadError("");
    try {
      setWorkspaceData(await loadWorkspaceData());
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : "Unable to load reports.");
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshWorkspaceData();
  }, [refreshWorkspaceData]);

  const dues = (workspaceData ?? []).flatMap((item) => item.dues);
  const contributions = (workspaceData ?? []).flatMap((item) =>
    item.contributions.filter((record) => record.status === "confirmed"),
  );
  const payoutRecords = (workspaceData ?? []).flatMap((item) => item.payoutRecords);
  const days = period === "Last 30 days" ? 30 : period === "Last 90 days" ? 90 : null;
  const now = new Date();
  const cutoff = days === null ? new Date(now.getFullYear(), 0, 1) : new Date(now.getTime() - days * 86_400_000);
  const withinPeriod = (value: string) => {
    const date = new Date(value);
    return date >= cutoff && date <= now;
  };
  const periodContributions = contributions.filter((record) => withinPeriod(record.recordedAt));
  const periodPayouts = payoutRecords.filter((record) => withinPeriod(record.paymentDate));

  const memberStatements = useMemo(() => {
    const members = new Map<string, MemberStatement>();
    for (const data of workspaceData ?? []) {
      for (const due of data.dues) {
        const key = `${due.member.id}:${due.group.id}`;
        const row = members.get(key) ?? {
          id: key,
          name: due.member.fullName,
          group: due.group.name,
          contributed: 0,
          outstanding: 0,
        };
        const linked = data.contributions
          .filter((record) => record.status === "confirmed" && record.due?.id === due.id)
          .reduce((sum, record) => sum + koboToNaira(record.amountKobo), 0);
        row.contributed += linked;
        if (due.status !== "waived" && due.status !== "cancelled" && hasFallenDue(due)) {
          row.outstanding += Math.max(koboToNaira(due.expectedAmountKobo) - linked, 0);
        }
        members.set(key, row);
      }
    }
    return [...members.values()];
  }, [workspaceData]);

  const groupPerformance = (workspaceData ?? []).map(({ group, dues: groupDues, contributions: groupContributions }) => {
    const expected = groupDues
      .filter((due) => due.status !== "waived" && due.status !== "cancelled" && hasFallenDue(due))
      .reduce((sum, due) => sum + koboToNaira(due.expectedAmountKobo), 0);
    const collected = groupContributions
      .filter((record) => record.status === "confirmed")
      .reduce((sum, record) => sum + koboToNaira(record.amountKobo), 0);
    return { id: group.id, name: group.name, expected, collected, rate: expected ? Math.min(Math.round((collected / expected) * 100), 100) : 0 };
  });

  const monthlyContributions = useMemo(() => {
    const now = new Date();
    const monthStart = new Date(now.getFullYear(), now.getMonth() - 5, 1);
    const months = Array.from({ length: 6 }, (_, index) => {
      const date = new Date(monthStart.getFullYear(), monthStart.getMonth() + index, 1);
      return { key: `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`, label: date.toLocaleDateString("en-NG", { month: "short" }), total: 0 };
    });
    for (const record of contributions) {
      const key = record.recordedAt.slice(0, 7);
      const month = months.find((item) => item.key === key);
      if (month) month.total += koboToNaira(record.amountKobo);
    }
    return months;
  }, [contributions]);

  function exportCsv() {
    let rows: string[][];
    if (category === "Contribution Reports") {
      rows = [["Group", "Member", "Amount (NGN)", "Date"], ...periodContributions.map((record) => [record.group.name, record.member.fullName, String(koboToNaira(record.amountKobo)), formatDate(record.recordedAt)])];
    } else if (category === "Outstanding") {
      rows = [["Group", "Member", "Due date", "Outstanding (NGN)"], ...dues.filter((due) => due.status !== "paid" && due.status !== "waived" && due.status !== "cancelled" && hasFallenDue(due)).map((due) => {
        const paid = contributions.filter((record) => record.due?.id === due.id).reduce((sum, record) => sum + koboToNaira(record.amountKobo), 0);
        return [due.group.name, due.member.fullName, formatDate(due.dueDate), String(Math.max(koboToNaira(due.expectedAmountKobo) - paid, 0))];
      })];
    } else if (category === "Payout Reports") {
      rows = [["Group", "Member", "Amount (NGN)", "Date", "Reference"], ...periodPayouts.map((record) => [record.schedule.group.name, record.schedule.member.fullName, String(koboToNaira(record.amountKobo)), formatDate(record.paymentDate), record.reference ?? ""])];
    } else if (category === "Group Performance") {
      rows = [["Group", "Expected (NGN)", "Collected (NGN)", "Collection rate (%)"], ...groupPerformance.map((group) => [group.name, String(group.expected), String(group.collected), String(group.rate)])];
    } else {
      rows = [["Member", "Group", "Contributed (NGN)", "Outstanding (NGN)"], ...memberStatements.map((row) => [row.name, row.group, String(row.contributed), String(row.outstanding)])];
    }
    const csv = rows.map((row) => row.map((cell) => `"${cell.replaceAll('"', '""')}"`).join(",")).join("\r\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `ajoflow-${category.toLocaleLowerCase().replaceAll(" ", "-")}.csv`;
    anchor.click();
    URL.revokeObjectURL(url);
    setNotice(`${category} exported for ${period}.`);
  }

  return (
    <WorkspaceShell activeSection="Reports">
      {notice && <div className={styles.notice} role="status"><span>{notice}</span><button aria-label="Dismiss message" onClick={() => setNotice("")} type="button"><FiX aria-hidden="true" /></button></div>}
      {(isLoading || loadError || dues.length > 0 || contributions.length > 0 || payoutRecords.length > 0) && <section className={styles.pageHeading}>
        <div><h1>Financial Reports &amp; Analytics</h1><p>Reports and summaries calculated from your group records.</p></div>
        {!isLoading && !loadError && (workspaceData?.length ?? 0) > 0 && <div className={styles.exportActions}><button className={styles.secondaryButton} onClick={() => window.print()} type="button"><FiFileText aria-hidden="true" /><span>Print / PDF</span></button><button className={styles.primaryButton} onClick={exportCsv} type="button"><FiDownload aria-hidden="true" /><span>Export CSV</span></button></div>}
      </section>}
      {isLoading ? <p role="status">Loading reports…</p> : loadError ? (
        <section className={styles.emptyState} role="alert"><h2>Reports could not be loaded</h2><p>{loadError}</p><button className={styles.primaryButton} onClick={() => void refreshWorkspaceData()} type="button">Try again</button></section>
      ) : !dues.length && !contributions.length && !payoutRecords.length ? <EmptyState
        icon={<FiFileText aria-hidden="true" />}
        title="Reports will appear as your group activity grows"
        description="Create a group and record contributions or payouts to see database-backed reporting here."
        primaryAction={<Link className={styles.primaryButton} href="/groups">Create a group</Link>}
      /> : <>
        <section className={styles.reportControls} aria-label="Report category and period">
          <div className={styles.categoryTabs} role="group" aria-label="Report category">{categories.map((item) => <button aria-pressed={category === item} className={category === item ? styles.tabActive : ""} key={item} onClick={() => setCategory(item)} type="button">{item}</button>)}</div>
          <label><span className={styles.visuallyHidden}>Report period</span><select onChange={(event) => setPeriod(event.currentTarget.value as ReportPeriod)} value={period}><option>Last 30 days</option><option>Last 90 days</option><option>This year</option></select></label>
        </section>
        {category === "Contribution Reports" && <section className={styles.chartGrid}><article className={styles.chartCard}><header><h2>Confirmed Contributions</h2><small>{period}</small></header><div className={styles.performanceList}>{periodContributions.length ? periodContributions.map((record) => <div className={styles.performanceItem} key={record.id}><div><span>{record.member.fullName} · {record.group.name}</span><strong>{money(koboToNaira(record.amountKobo))}</strong></div><small>{formatDate(record.recordedAt)}</small></div>) : <p>No confirmed contributions during this period.</p>}</div><footer><span>Total confirmed</span><strong>{money(periodContributions.reduce((sum, record) => sum + koboToNaira(record.amountKobo), 0))}</strong></footer></article><article className={styles.chartCard}><header><h2>Monthly contributions</h2><small>Last six months</small></header><div className={styles.performanceList}>{monthlyContributions.map((month) => <div className={styles.performanceItem} key={month.key}><div><span>{month.label}</span><strong>{money(month.total)}</strong></div></div>)}</div></article></section>}
        {category === "Outstanding" && <section className={styles.statementCard}><header><div><h2>Outstanding dues</h2><p>Unpaid balances calculated from dues and confirmed contributions.</p></div></header><div className={styles.tableScroll}><table><thead><tr><th>Member</th><th>Group</th><th>Due date</th><th className={styles.numeric}>Balance</th></tr></thead><tbody>{dues.filter((due) => due.status !== "paid" && due.status !== "waived" && due.status !== "cancelled").map((due) => { const paid = contributions.filter((record) => record.due?.id === due.id).reduce((sum, record) => sum + koboToNaira(record.amountKobo), 0); const balance = Math.max(koboToNaira(due.expectedAmountKobo) - paid, 0); return <tr key={due.id}><td>{due.member.fullName}</td><td>{due.group.name}</td><td>{formatDate(due.dueDate)}</td><td className={styles.numeric}>{money(balance)}</td></tr>; })}</tbody></table></div></section>}
        {category === "Payout Reports" && <section className={styles.statementCard}><header><div><h2>Recorded payouts</h2><p>Organizer-recorded payouts during {period.toLowerCase()}.</p></div></header><div className={styles.tableScroll}><table><thead><tr><th>Member</th><th>Group</th><th>Date</th><th className={styles.numeric}>Amount</th><th>Reference</th></tr></thead><tbody>{periodPayouts.map((record) => <tr key={record.id}><td>{record.schedule.member.fullName}</td><td>{record.schedule.group.name}</td><td>{formatDate(record.paymentDate)}</td><td className={styles.numeric}>{money(koboToNaira(record.amountKobo))}</td><td>{record.reference ?? "—"}</td></tr>)}</tbody></table></div></section>}
        {category === "Group Performance" && <section className={styles.performanceList}>{groupPerformance.map((group) => <article className={styles.performanceItem} key={group.id}><div><span>{group.name}</span><strong>{group.rate}%</strong></div><div className={styles.progressTrack}><span style={{ width: `${group.rate}%` }} /></div><small>{money(group.collected)} collected of {money(group.expected)} expected</small></article>)}</section>}
        {category === "Member Statements" && <section className={styles.statementCard}><header><div><h2>Member Statements</h2><p>Contribution totals and outstanding balances from current records.</p></div></header><div className={styles.tableScroll}><table><thead><tr><th>Member</th><th>Group</th><th className={styles.numeric}>Total Contributed</th><th className={styles.numeric}>Outstanding</th></tr></thead><tbody>{memberStatements.map((row) => <tr key={row.id}><td>{row.name}</td><td>{row.group}</td><td className={styles.numeric}>{money(row.contributed)}</td><td className={styles.numeric}>{money(row.outstanding)}</td></tr>)}</tbody></table></div></section>}
        <p className={styles.previewNote}><FiInfo aria-hidden="true" />Totals use records available from the backend for your groups.</p>
      </>}
    </WorkspaceShell>
  );
}

export default Reports;
