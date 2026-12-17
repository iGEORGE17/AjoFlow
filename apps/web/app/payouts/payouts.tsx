"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  FiCheckCircle,
  FiClock,
  FiCreditCard,
  FiInfo,
  FiRepeat,
  FiSearch,
  FiUsers,
} from "react-icons/fi";
import WorkspaceShell from "../workspace-shell";
import EmptyState from "../empty-state";
import styles from "./payouts.module.css";
import {
  formatDate,
  koboToNaira,
  loadWorkspaceData,
  type GroupData,
} from "../../lib/workspace-data";

type PayoutStatus = "Scheduled" | "Due" | "Delayed" | "Paid" | "Cancelled";
type Payout = {
  id: string;
  member: string;
  group: string;
  position: number;
  date: string;
  amount: number;
  status: PayoutStatus;
  reference?: string;
};

const money = (amount: number) => new Intl.NumberFormat("en-NG", {
  style: "currency",
  currency: "NGN",
  maximumFractionDigits: 0,
}).format(amount);

function PayoutStatusBadge({ status }: { status: PayoutStatus }) {
  const className = status === "Paid" ? styles.statusRecorded : status === "Delayed" ? styles.statusDelayed : styles.statusScheduled;
  const icon = status === "Paid" ? <FiCheckCircle aria-hidden="true" /> : status === "Delayed" ? <FiInfo aria-hidden="true" /> : <FiClock aria-hidden="true" />;
  return <span className={`${styles.statusBadge} ${className}`}>{icon}{status}</span>;
}

function Payouts() {
  const [workspaceData, setWorkspaceData] = useState<GroupData[] | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [groupFilter, setGroupFilter] = useState("All Groups");

  const refreshWorkspaceData = useCallback(async () => {
    setIsLoading(true);
    setLoadError("");
    try {
      setWorkspaceData(await loadWorkspaceData());
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : "Unable to load payouts.");
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshWorkspaceData();
  }, [refreshWorkspaceData]);

  const payouts = useMemo(() => {
    const records = (workspaceData ?? []).flatMap(({ payoutSchedules, payoutRecords }) =>
      payoutSchedules.map((schedule) => {
        const payoutRecord = payoutRecords.find((record) => record.schedule.id === schedule.id);
        const status: PayoutStatus = payoutRecord || schedule.status === "paid"
          ? "Paid"
          : schedule.status === "due"
            ? "Due"
            : schedule.status === "delayed"
              ? "Delayed"
              : schedule.status === "cancelled"
                ? "Cancelled"
                : "Scheduled";
        return {
          id: schedule.id,
          member: schedule.member.fullName,
          group: schedule.group.name,
          position: schedule.payoutPosition,
          date: schedule.scheduledDate,
          amount: koboToNaira(schedule.expectedAmountKobo),
          status,
          reference: payoutRecord?.reference ?? undefined,
        };
      }),
    );
    return records.sort((left, right) => left.date.localeCompare(right.date));
  }, [workspaceData]);
  const groupOptions = [...new Set(payouts.map((payout) => payout.group))];
  const filteredPayouts = payouts.filter((payout) => {
    const query = searchQuery.trim().toLocaleLowerCase();
    const matchesGroup = groupFilter === "All Groups" || payout.group === groupFilter;
    const matchesQuery = !query || `${payout.member} ${payout.group} ${payout.status} ${payout.reference ?? ""}`.toLocaleLowerCase().includes(query);
    return matchesGroup && matchesQuery;
  });
  const payoutRecords = (workspaceData ?? []).flatMap((data) => data.payoutRecords);
  const scheduledTotal = payouts.filter((payout) => payout.status !== "Cancelled").reduce((sum, payout) => sum + payout.amount, 0);
  const upcomingTotal = payouts.filter((payout) => payout.status === "Scheduled" || payout.status === "Due").reduce((sum, payout) => sum + payout.amount, 0);
  const recordedTotal = payoutRecords.reduce((sum, record) => sum + koboToNaira(record.amountKobo), 0);
  const delayedTotal = payouts.filter((payout) => payout.status === "Delayed").reduce((sum, payout) => sum + payout.amount, 0);

  return (
    <WorkspaceShell activeSection="Payouts" onSearchChange={setSearchQuery} searchPlaceholder="Search members, groups..." searchValue={searchQuery}>
      {(isLoading || loadError || payouts.length > 0 || payoutRecords.length > 0) && <section className={styles.pageHeading}>
        <div><h1>Payout Management</h1><p>Group payout schedules and recorded disbursements.</p></div>
      </section>}
      {isLoading ? <p role="status">Loading payouts…</p> : loadError ? (
        <section className={styles.emptyCell} role="alert"><p>{loadError}</p><button className={styles.primaryButton} onClick={() => void refreshWorkspaceData()} type="button">Try again</button></section>
      ) : payouts.length === 0 && payoutRecords.length === 0 ? <EmptyState
        icon={<FiCreditCard aria-hidden="true" />}
        title="No payouts scheduled yet"
        description="Payout schedules and transfer records will appear here when groups have payout activity."
      /> : <>
        <section className={styles.summaryGrid} aria-label="Payout summary">
          <article><span>Total Scheduled Value</span><strong>{money(scheduledTotal)}</strong></article>
          <article><span>Upcoming Payouts</span><strong>{money(upcomingTotal)}</strong></article>
          <article><span>Recorded Disbursements</span><strong className={styles.recordedValue}>{money(recordedTotal)}</strong></article>
          <article><span>Delayed Payouts</span><strong className={styles.delayedValue}>{money(delayedTotal)}</strong></article>
        </section>
        <section className={styles.timelinePanel} aria-labelledby="timeline-title">
          <header className={styles.sectionHeader}><div><span className={styles.sectionIcon}><FiRepeat aria-hidden="true" /></span><span><h2 id="timeline-title">Payout Timeline</h2><p>Scheduled positions and recorded disbursements.</p></span></div></header>
          {payouts.length ? <div className={styles.timelineScroll}><div className={styles.timelineTrack}>
            {payouts.map((payout) => <article className={`${styles.timelineItem} ${payout.status === "Due" ? styles.timelineNext : ""}`} key={payout.id}>
              <span className={styles.timelineNode}>{payout.status === "Paid" ? <FiCheckCircle aria-hidden="true" /> : <FiUsers aria-hidden="true" />}</span>
              <div className={styles.timelineCard}><div className={styles.timelineMeta}><strong>Position #{payout.position}</strong><PayoutStatusBadge status={payout.status} /></div><strong className={styles.timelineName}>{payout.member}</strong><span className={styles.timelineAmount}>{payout.group} · {money(payout.amount)}</span><small>{formatDate(payout.date)}</small></div>
            </article>)}
          </div></div> : <p className={styles.emptyCell}>No payout schedules have been created.</p>}
        </section>
        <section className={styles.scheduleSection} aria-labelledby="schedule-title">
          <div className={styles.scheduleHeading}><div><h2 id="schedule-title">Payout Schedule</h2><p>Expected disbursements and their current status.</p></div><div className={styles.scheduleFilters}><label className={styles.inlineSearch}><FiSearch aria-hidden="true" /><input aria-label="Search payout records" onChange={(event) => setSearchQuery(event.currentTarget.value)} placeholder="Search payouts" value={searchQuery} /></label><label><span className={styles.visuallyHidden}>Filter payouts by group</span><select onChange={(event) => setGroupFilter(event.currentTarget.value)} value={groupFilter}><option>All Groups</option>{groupOptions.map((item) => <option key={item}>{item}</option>)}</select></label></div></div>
          <div className={styles.tableCard}><div className={styles.tableScroll}><table className={styles.payoutTable}>
            <thead><tr><th scope="col">Member</th><th scope="col">Group</th><th scope="col">Position</th><th scope="col">Scheduled Date</th><th className={styles.numeric} scope="col">Expected Amount</th><th scope="col">Payout Status</th><th scope="col">Reference</th></tr></thead>
            <tbody>{filteredPayouts.map((payout) => <tr key={payout.id}>
              <td className={styles.memberName}>{payout.member}</td><td>{payout.group}</td><td>#{payout.position}</td><td>{formatDate(payout.date)}</td><td className={styles.numeric}>{money(payout.amount)}</td><td><PayoutStatusBadge status={payout.status} /></td><td>{payout.reference ?? "—"}</td>
            </tr>)}{!filteredPayouts.length && <tr><td className={styles.emptyCell} colSpan={7}>No payout schedules match these filters.</td></tr>}</tbody>
          </table></div><footer className={styles.tableFooter}><span>{filteredPayouts.length} payout schedules shown</span><span>Amounts shown in NGN</span></footer></div>
        </section>
      </>}
    </WorkspaceShell>
  );
}

export default Payouts;
