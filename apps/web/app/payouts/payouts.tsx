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
  FiX,
} from "react-icons/fi";
import WorkspaceShell from "../workspace-shell";
import EmptyState from "../empty-state";
import styles from "./payouts.module.css";
import { EditPayoutDialog, RecordPayoutDialog, RotationDialog } from "./payout-dialogs";
import { canRecord, loadBusinessRoles, type BusinessRole } from "../../lib/money-actions";
import {
  formatDate,
  koboToNaira,
  loadWorkspaceData,
  todayInLagos,
  type ApiPayoutSchedule,
  type GroupData,
} from "../../lib/workspace-data";

type PayoutStatus = "Scheduled" | "Due" | "Late" | "Delayed" | "Paid" | "Cancelled";
type PayoutAction = { kind: "record" | "edit"; schedule: ApiPayoutSchedule } | { kind: "rotation" };

const money = (amount: number) => new Intl.NumberFormat("en-NG", {
  style: "currency",
  currency: "NGN",
  maximumFractionDigits: 0,
}).format(amount);

function PayoutStatusBadge({ status }: { status: PayoutStatus }) {
  const className = status === "Paid" ? styles.statusRecorded
    : status === "Delayed" || status === "Late" ? styles.statusDelayed
      : status === "Cancelled" ? styles.statusCancelled : styles.statusScheduled;
  const icon = status === "Paid" ? <FiCheckCircle aria-hidden="true" /> : status === "Delayed" || status === "Late" ? <FiInfo aria-hidden="true" /> : status === "Cancelled" ? <FiX aria-hidden="true" /> : <FiClock aria-hidden="true" />;
  return <span className={`${styles.statusBadge} ${className}`}>{icon}{status}</span>;
}

function Payouts() {
  const [workspaceData, setWorkspaceData] = useState<GroupData[] | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [groupFilter, setGroupFilter] = useState("All Groups");
  const [roles, setRoles] = useState<Map<string, BusinessRole>>(new Map());
  const [action, setAction] = useState<PayoutAction | null>(null);
  const [notice, setNotice] = useState("");

  const refreshWorkspaceData = useCallback(async (quiet = false) => {
    if (!quiet) setIsLoading(true);
    setLoadError("");
    try {
      const [data, businessRoles] = await Promise.all([loadWorkspaceData(), loadBusinessRoles()]);
      setWorkspaceData(data);
      setRoles(businessRoles);
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : "Unable to load payouts.");
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    // Loading on mount; the state updates happen after the requests resolve.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void refreshWorkspaceData();
  }, [refreshWorkspaceData]);

  const managesGroup = useCallback((data: GroupData) => canRecord(roles.get(data.group.business.id)), [roles]);
  // Circles the user manages with members but no payout slots yet.
  const rotationGroups = useMemo(
    () => (workspaceData ?? []).filter((data) =>
      managesGroup(data)
      && data.group.status === "active"
      && data.members.some((member) => member.status === "active")
      && !data.payoutSchedules.some((schedule) => schedule.status !== "cancelled")),
    [workspaceData, managesGroup],
  );

  function done(message: string) {
    setAction(null);
    setNotice(message);
    void refreshWorkspaceData(true);
  }

  const payouts = useMemo(() => {
    const today = todayInLagos();
    const records = (workspaceData ?? []).flatMap((data) =>
      data.payoutSchedules.map((schedule) => {
        const payoutRecord = data.payoutRecords.find((record) => record.schedule.id === schedule.id);
        const date = schedule.scheduledDate.slice(0, 10);
        const status: PayoutStatus = payoutRecord || schedule.status === "paid"
          ? "Paid"
          : schedule.status === "cancelled"
            ? "Cancelled"
            : schedule.status === "delayed"
              ? "Delayed"
              : date < today
                ? "Late"
                : schedule.status === "due" || date === today
                  ? "Due"
                  : "Scheduled";
        return {
          schedule,
          manageable: managesGroup(data) && status !== "Paid",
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
  }, [workspaceData, managesGroup]);
  const groupOptions = [...new Set(payouts.map((payout) => payout.group))];
  // The timeline shows where things stand: the last two payouts made and the next six.
  const timeline = useMemo(() => {
    const active = payouts.filter((payout) => payout.status !== "Cancelled");
    const paid = active.filter((payout) => payout.status === "Paid");
    const open = active.filter((payout) => payout.status !== "Paid");
    return [...paid.slice(-2), ...open.slice(0, 6)];
  }, [payouts]);
  const filteredPayouts = payouts.filter((payout) => {
    const query = searchQuery.trim().toLocaleLowerCase();
    const matchesGroup = groupFilter === "All Groups" || payout.group === groupFilter;
    const matchesQuery = !query || `${payout.member} ${payout.group} ${payout.status} ${payout.reference ?? ""}`.toLocaleLowerCase().includes(query);
    return matchesGroup && matchesQuery;
  });
  const payoutRecords = (workspaceData ?? []).flatMap((data) => data.payoutRecords);
  const scheduledTotal = payouts.filter((payout) => payout.status !== "Cancelled").reduce((sum, payout) => sum + payout.amount, 0);
  const upcomingTotal = payouts.filter((payout) => payout.status === "Scheduled" || payout.status === "Due").reduce((sum, payout) => sum + payout.amount, 0);
  const lateTotal = payouts.filter((payout) => payout.status === "Late" || payout.status === "Delayed").reduce((sum, payout) => sum + payout.amount, 0);
  const recordedTotal = payoutRecords.reduce((sum, record) => sum + koboToNaira(record.amountKobo), 0);

  return (
    <WorkspaceShell activeSection="Payouts" headerAction={rotationGroups.length > 0 ? <button aria-label="Set up payout rotation" className={styles.headerAction} onClick={() => setAction({ kind: "rotation" })} type="button"><FiRepeat aria-hidden="true" /><span>Set up rotation</span></button> : undefined} onSearchChange={setSearchQuery} searchPlaceholder="Search members, groups..." searchValue={searchQuery}>
      {notice && <div className={styles.notice} role="status"><span>{notice}</span><button aria-label="Dismiss message" onClick={() => setNotice("")} type="button"><FiX aria-hidden="true" /></button></div>}
      {(isLoading || loadError || payouts.length > 0 || payoutRecords.length > 0) && <section className={styles.pageHeading}>
        <div><h1>Payout Management</h1><p>Group payout schedules and recorded disbursements.</p></div>
      </section>}
      {isLoading ? <p role="status">Loading payouts…</p> : loadError ? (
        <section className={styles.emptyCell} role="alert"><p>{loadError}</p><button className={styles.primaryButton} onClick={() => void refreshWorkspaceData()} type="button">Try again</button></section>
      ) : payouts.length === 0 && payoutRecords.length === 0 ? <EmptyState
        icon={<FiCreditCard aria-hidden="true" />}
        title="No payouts scheduled yet"
        description={rotationGroups.length > 0 ? "Set the order members receive the pot in, and AjoFlow will track each payout." : "Payout schedules and transfer records will appear here when groups have payout activity."}
        primaryAction={rotationGroups.length > 0 ? <button className={styles.primaryButton} onClick={() => setAction({ kind: "rotation" })} type="button"><FiRepeat aria-hidden="true" />Set up rotation</button> : undefined}
      /> : <>
        <section className={styles.summaryGrid} aria-label="Payout summary">
          <article><span>Total Scheduled Value</span><strong>{money(scheduledTotal)}</strong></article>
          <article><span>Upcoming Payouts</span><strong>{money(upcomingTotal)}</strong></article>
          <article><span>Recorded Disbursements</span><strong className={styles.recordedValue}>{money(recordedTotal)}</strong></article>
          <article><span>Late or Delayed</span><strong className={styles.delayedValue}>{money(lateTotal)}</strong></article>
        </section>
        <section className={styles.timelinePanel} aria-labelledby="timeline-title">
          <header className={styles.sectionHeader}><div><span className={styles.sectionIcon}><FiRepeat aria-hidden="true" /></span><span><h2 id="timeline-title">Payout Timeline</h2><p>The latest payouts made and the next ones due.</p></span></div></header>
          {timeline.length ? <div className={styles.timelineScroll}><div className={styles.timelineTrack}>
            {timeline.map((payout) => <article className={`${styles.timelineItem} ${payout.status === "Paid" ? styles.timelineDone : ""} ${payout.status === "Due" || payout.status === "Late" ? styles.timelineNext : ""}`} key={payout.id}>
              <span className={styles.timelineNode}>{payout.status === "Paid" ? <FiCheckCircle aria-hidden="true" /> : <FiUsers aria-hidden="true" />}</span>
              <div className={styles.timelineCard}><div className={styles.timelineMeta}><strong>Position #{payout.position}</strong><PayoutStatusBadge status={payout.status} /></div><strong className={styles.timelineName}>{payout.member}</strong><span className={styles.timelineAmount}>{payout.group} · {money(payout.amount)}</span><small>{formatDate(payout.date)}</small></div>
            </article>)}
          </div></div> : <p className={styles.emptyCell}>No payout schedules have been created.</p>}
        </section>
        <section className={styles.scheduleSection} aria-labelledby="schedule-title">
          <div className={styles.scheduleHeading}><div><h2 id="schedule-title">Payout Schedule</h2><p>Expected disbursements and their current status.</p></div><div className={styles.scheduleFilters}><label className={styles.inlineSearch}><FiSearch aria-hidden="true" /><input aria-label="Search payout records" onChange={(event) => setSearchQuery(event.currentTarget.value)} placeholder="Search payouts" value={searchQuery} /></label><label><span className={styles.visuallyHidden}>Filter payouts by group</span><select onChange={(event) => setGroupFilter(event.currentTarget.value)} value={groupFilter}><option>All Groups</option>{groupOptions.map((item) => <option key={item}>{item}</option>)}</select></label></div></div>
          <div className={styles.tableCard}><div className={styles.tableScroll}><table className={styles.payoutTable}>
            <thead><tr><th scope="col">Member</th><th scope="col">Group</th><th scope="col">Position</th><th scope="col">Scheduled Date</th><th className={styles.numeric} scope="col">Expected Amount</th><th scope="col">Payout Status</th><th scope="col">Reference</th><th scope="col"><span className={styles.visuallyHidden}>Actions</span></th></tr></thead>
            <tbody>{filteredPayouts.map((payout) => <tr key={payout.id}>
              <td className={styles.memberName}>{payout.member}</td><td>{payout.group}</td><td>#{payout.position}</td><td>{formatDate(payout.date)}</td><td className={styles.numeric}>{money(payout.amount)}</td><td><PayoutStatusBadge status={payout.status} /></td><td>{payout.reference ?? "—"}</td>
              <td>{payout.manageable && <span className={styles.rowActions}>
                {payout.status !== "Cancelled" && <button aria-label={`Record payout to ${payout.member}`} className={styles.rowAction} onClick={() => setAction({ kind: "record", schedule: payout.schedule })} type="button">Record payout</button>}
                <button aria-label={`Edit ${payout.member}’s payout`} className={`${styles.rowAction} ${styles.rowActionMuted}`} onClick={() => setAction({ kind: "edit", schedule: payout.schedule })} type="button">{payout.status === "Cancelled" ? "Restore" : "Edit"}</button>
              </span>}</td>
            </tr>)}{!filteredPayouts.length && <tr><td className={styles.emptyCell} colSpan={8}>No payout schedules match these filters.</td></tr>}</tbody>
          </table></div><footer className={styles.tableFooter}><span>{filteredPayouts.length} payout schedules shown</span><span>Amounts shown in NGN</span></footer></div>
        </section>
      </>}

      {action?.kind === "rotation" && rotationGroups.length > 0 && <RotationDialog groups={rotationGroups} onClose={() => setAction(null)} onDone={done} />}
      {action?.kind === "record" && <RecordPayoutDialog onClose={() => setAction(null)} onDone={done} schedule={action.schedule} />}
      {action?.kind === "edit" && <EditPayoutDialog onClose={() => setAction(null)} onDone={done} schedule={action.schedule} />}
    </WorkspaceShell>
  );
}

export default Payouts;
