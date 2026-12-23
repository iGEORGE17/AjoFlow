"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  FiAlertCircle,
  FiArrowRight,
  FiCalendar,
  FiCheckCircle,
  FiClock,
  FiLayers,
  FiPieChart,
  FiPlus,
  FiRepeat,
  FiShoppingBag,
  FiTarget,
  FiTrendingUp,
  FiUserPlus,
  FiUsers,
} from "react-icons/fi";
import WorkspaceShell from "../workspace-shell";
import { useAuth } from "../auth-provider";
import EmptyState from "../empty-state";
import CollectionTrendChart, { type TrendMonth } from "./collection-trend-chart";
import styles from "./dashboard.module.css";
import {
  apiGet,
  formatDate,
  hasFallenDue,
  koboToNaira,
  loadWorkspaceData,
  type ApiGroup,
  type GroupData,
} from "../../lib/workspace-data";
import { frequencyLabels, money, summarizeMembership, type ApiPlan } from "../../lib/membership";

type ApiMembership = { groupId: string; role: "member" | "organizer" };
type RangeKey = "7" | "30" | "90" | "custom";

const rangeOptions: Array<{ key: RangeKey; label: string }> = [
  { key: "7", label: "7 days" },
  { key: "30", label: "30 days" },
  { key: "90", label: "90 days" },
  { key: "custom", label: "Custom" },
];

const upcomingPayoutStatuses = ["scheduled", "due", "delayed"];

const compactMoney = (amount: number) => new Intl.NumberFormat("en-NG", {
  style: "currency",
  currency: "NGN",
  notation: "compact",
  maximumFractionDigits: 1,
}).format(amount);

/** A local calendar date as YYYY-MM-DD, comparable with the API's dates. */
function isoDay(date: Date): string {
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
}

function daysAgo(days: number): string {
  const date = new Date();
  date.setDate(date.getDate() - days);
  return isoDay(date);
}

function greeting(): string {
  const hour = new Date().getHours();
  return hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
}

function relativeTime(value: string): string {
  const minutes = Math.round((Date.now() - new Date(value).getTime()) / 60000);
  if (minutes < 1) return "Just now";
  if (minutes < 60) return `${minutes} min${minutes === 1 ? "" : "s"} ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} hour${hours === 1 ? "" : "s"} ago`;
  if (hours < 48) return "Yesterday";
  return formatDate(value);
}

function shortDate(value: string): string {
  return new Intl.DateTimeFormat("en-NG", { month: "short", day: "numeric" }).format(new Date(`${value.slice(0, 10)}T12:00:00`));
}

function typeIcon(type: ApiGroup["groupType"]) {
  if (type === "fixed_savings") return <FiShoppingBag aria-hidden="true" />;
  if (type === "cooperative") return <FiUsers aria-hidden="true" />;
  return <FiRepeat aria-hidden="true" />;
}

/** What a group's dues add up to (waived and cancelled left out), and what was paid. */
function groupTotals(data: GroupData) {
  return {
    // Only what has fallen due: upcoming dues aren't expected yet.
    expected: data.dues
      .filter((due) => due.status !== "waived" && due.status !== "cancelled" && hasFallenDue(due))
      .reduce((sum, due) => sum + koboToNaira(due.expectedAmountKobo), 0),
    collected: data.contributions
      .filter((record) => record.status === "confirmed")
      .reduce((sum, record) => sum + koboToNaira(record.amountKobo), 0),
  };
}

function Dashboard() {
  const { user } = useAuth();
  const [workspaceData, setWorkspaceData] = useState<GroupData[] | null>(null);
  const [memberships, setMemberships] = useState<ApiMembership[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [range, setRange] = useState<RangeKey>("30");
  const [customFrom, setCustomFrom] = useState(() => daysAgo(29));
  const [customTo, setCustomTo] = useState(() => isoDay(new Date()));
  const firstName = user?.fullName?.trim().split(/\s+/)[0] || "there";

  const refresh = useCallback(async () => {
    setIsLoading(true);
    setLoadError("");
    try {
      const [data, apiMemberships] = await Promise.all([
        loadWorkspaceData(),
        apiGet<ApiMembership[]>("groups/memberships"),
      ]);
      setWorkspaceData(data);
      setMemberships(apiMemberships);
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : "Unable to load your dashboard.");
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  // As on My Groups: organizing means groups this user created; joined means
  // someone else's groups this user is an active member of.
  const organized = useMemo(() => (workspaceData ?? []).filter((data) => data.group.createdByMe), [workspaceData]);
  const joined = useMemo(() => {
    const memberOf = new Set(memberships.map((membership) => membership.groupId));
    return (workspaceData ?? []).filter((data) => !data.group.createdByMe && memberOf.has(data.group.id));
  }, [workspaceData, memberships]);

  const [rangeStart, rangeEnd] = range === "custom"
    ? [customFrom <= customTo ? customFrom : customTo, customFrom <= customTo ? customTo : customFrom]
    : [daysAgo(Number(range) - 1), isoDay(new Date())];
  const inRange = (value: string) => {
    const day = value.slice(0, 10);
    return day >= rangeStart && day <= rangeEnd;
  };
  const rangeLabel = range === "custom" ? `${formatDate(rangeStart)} – ${formatDate(rangeEnd)}` : `the last ${range} days`;

  const organizedDues = organized.flatMap((data) => data.dues);
  const organizedContributions = organized.flatMap((data) => data.contributions.filter((record) => record.status === "confirmed"));
  const expectedInRange = organizedDues
    .filter((due) => due.status !== "waived" && due.status !== "cancelled" && inRange(due.dueDate))
    .reduce((sum, due) => sum + koboToNaira(due.expectedAmountKobo), 0);
  const collectedInRange = organizedContributions
    .filter((record) => inRange(record.recordedAt))
    .reduce((sum, record) => sum + koboToNaira(record.amountKobo), 0);

  // Outstanding is what is owed now, whatever the range.
  const paidByDue = new Map<string, number>();
  for (const record of organizedContributions) {
    if (record.due) paidByDue.set(record.due.id, (paidByDue.get(record.due.id) ?? 0) + koboToNaira(record.amountKobo));
  }
  const openDues = organizedDues
    .filter((due) => ["pending", "partially_paid", "overdue"].includes(due.status) && hasFallenDue(due))
    .map((due) => ({ due, remaining: Math.max(koboToNaira(due.expectedAmountKobo) - (paidByDue.get(due.id) ?? 0), 0) }))
    .filter((item) => item.remaining > 0);
  const outstanding = openDues.reduce((sum, item) => sum + item.remaining, 0);
  const membersOwing = new Set(openDues.map((item) => item.due.member.id)).size;

  const upcomingPayouts = organized
    .flatMap((data) => data.payoutSchedules)
    .filter((schedule) => upcomingPayoutStatuses.includes(schedule.status))
    .sort((left, right) => left.scheduledDate.localeCompare(right.scheduledDate));
  const upcomingTotal = upcomingPayouts.reduce((sum, schedule) => sum + koboToNaira(schedule.expectedAmountKobo), 0);

  const trendMonths: TrendMonth[] = useMemo(() => {
    const now = new Date();
    return Array.from({ length: 6 }, (_, index) => {
      const date = new Date(now.getFullYear(), now.getMonth() - 5 + index, 1);
      const key = isoDay(date).slice(0, 7);
      return {
        label: new Intl.DateTimeFormat("en-NG", { month: "short" }).format(date),
        fullLabel: new Intl.DateTimeFormat("en-NG", { month: "long", year: "numeric" }).format(date),
        year: date.getFullYear(),
        expected: organized
          .flatMap((data) => data.dues)
          .filter((due) => due.status !== "waived" && due.status !== "cancelled" && hasFallenDue(due) && due.dueDate.slice(0, 7) === key)
          .reduce((sum, due) => sum + koboToNaira(due.expectedAmountKobo), 0),
        collected: organized
          .flatMap((data) => data.contributions)
          .filter((record) => record.status === "confirmed" && record.recordedAt.slice(0, 7) === key)
          .reduce((sum, record) => sum + koboToNaira(record.amountKobo), 0),
      };
    });
  }, [organized]);

  const dueStatusById = new Map(organizedDues.map((due) => [due.id, due.status]));
  const recentTransactions = [...organizedContributions]
    .sort((left, right) => right.recordedAt.localeCompare(left.recordedAt))
    .slice(0, 5);

  const activity = [
    ...organizedContributions.map((record) => ({
      key: `c-${record.id}`,
      tone: styles.dotSuccess,
      text: record.reference
        ? <>Receipt <strong>{record.reference}</strong> recorded for {record.member.fullName}</>
        : <>{money(koboToNaira(record.amountKobo))} contribution recorded for {record.member.fullName}</>,
      time: record.recordedAt,
    })),
    ...organized.flatMap((data) => data.payoutRecords.map((record) => ({
      key: `p-${record.id}`,
      tone: styles.dotForest,
      text: <>Payout of {money(koboToNaira(record.amountKobo))} recorded for {record.schedule.member.fullName}</>,
      time: record.paymentDate,
    }))),
    ...organized.flatMap((data) => data.members
      .filter((member) => member.role === "member" && member.status === "active")
      .map((member) => ({
        key: `m-${data.group.id}-${member.id}`,
        tone: styles.dotMint,
        text: <>{member.user.fullName} joined {data.group.name}</>,
        time: member.joinedAt,
      }))),
  ]
    .sort((left, right) => right.time.localeCompare(left.time))
    .slice(0, 4);

  const isOrganizing = organized.length > 0;
  const hasJoined = joined.length > 0;
  const showEmptyState = !isLoading && !loadError && !isOrganizing && !hasJoined;
  const subtitle = isOrganizing && hasJoined
    ? "Here’s an overview of the circles you organize and the ones you’ve joined."
    : isOrganizing
      ? "Here’s an overview of the circles you organize."
      : "Here’s an overview of the circles you’ve joined.";

  function renderJoinedCard(data: GroupData) {
    const summary = user ? summarizeMembership({ plan: null, ...data }, user.id) : null;
    const plan = data.dues.find((due) => due.member.id === user?.id)?.plan;
    const frequency = plan ? frequencyLabels[plan.frequency as ApiPlan["frequency"]] ?? plan.frequency : null;
    const pill = !summary
      ? null
      : summary.overdueDues.length > 0
        ? <span className={`${styles.pill} ${styles.pillOverdue}`}><FiAlertCircle aria-hidden="true" />Overdue</span>
        : summary.outstanding > 0
          ? <span className={`${styles.pill} ${styles.pillDue}`}><FiClock aria-hidden="true" />{money(summary.outstanding)} due</span>
          : summary.hasDues
            ? <span className={`${styles.pill} ${styles.pillPaid}`}><FiCheckCircle aria-hidden="true" />Paid up</span>
            : <span className={`${styles.pill} ${styles.pillNeutral}`}>No dues yet</span>;
    return (
      <article className={`${styles.panel} ${styles.joinedCard}`} key={data.group.id}>
        <div className={styles.joinedTop}>
          <span className={styles.joinedIcon}>{typeIcon(data.group.groupType)}</span>
          <div className={styles.joinedCopy}>
            <div className={styles.joinedTitle}>
              <h3>{data.group.name}</h3>
              {data.group.inviteCode && <span className={styles.codeChip}>{data.group.inviteCode}</span>}
            </div>
            <p>
              {[
                data.group.createdBy ? `Organized by ${data.group.createdBy.fullName}` : null,
                plan ? `${money(koboToNaira(plan.amountKobo))} / ${frequency}` : null,
              ].filter(Boolean).join(" · ") || "No contribution plan yet"}
            </p>
          </div>
          {pill}
        </div>
        <div className={styles.joinedFoot}>
          <span>Your payout: <strong>{summary?.payout ? `#${summary.payout.payoutPosition} · ${formatDate(summary.payout.scheduledDate)}` : "Not scheduled"}</strong></span>
          <Link href={`/groups/membership?groupId=${encodeURIComponent(data.group.id)}`}>My membership<FiArrowRight aria-hidden="true" /></Link>
        </div>
      </article>
    );
  }

  function progressTone(rate: number, status: ApiGroup["status"]) {
    if (status === "paused") return styles.fillMuted;
    if (rate >= 85) return styles.fillSuccess;
    if (rate >= 70) return styles.fillForest;
    return styles.fillWarning;
  }

  return (
    <WorkspaceShell
      activeSection="Overview"
      headerAction={isOrganizing ? <Link aria-label="Record contribution" className={styles.headerAction} href="/contributions?record=1"><FiPlus aria-hidden="true" /><span className={styles.headerActionLabel}>Record contribution</span></Link> : undefined}
    >
      {showEmptyState ? (
        <EmptyState
          icon={<FiLayers aria-hidden="true" />}
          title="Your dashboard is ready for its first savings group"
          description="Start a circle to invite members, track contributions and plan payouts, or join one with an invitation code."
          primaryAction={<Link className={styles.primaryButton} href="/groups/new"><FiPlus aria-hidden="true" />Create a group</Link>}
          secondaryAction={<Link className={styles.secondaryButton} href="/join"><FiUserPlus aria-hidden="true" />Join a group</Link>}
        />
      ) : (
        <div className={styles.page}>
          <section className={styles.welcome}>
            <div>
              <h1>{greeting()}, {firstName}</h1>
              <p>{isLoading || loadError ? "Here’s an overview of your circles." : subtitle}</p>
            </div>
            <div className={styles.welcomeActions}>
              <Link className={styles.secondaryButton} href="/join"><FiUserPlus aria-hidden="true" />Join a group</Link>
              {isOrganizing && (
                <div className={styles.rangeControl} role="group" aria-label="Date range for expected and collected totals">
                  {rangeOptions.map((option) => (
                    <button aria-pressed={range === option.key} className={range === option.key ? styles.rangeActive : ""} key={option.key} onClick={() => setRange(option.key)} type="button">
                      {option.key === "custom" && <FiCalendar aria-hidden="true" />}{option.label}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </section>

          {isOrganizing && range === "custom" && (
            <div className={styles.customRange}>
              <label>From<input max={customTo} onChange={(event) => setCustomFrom(event.currentTarget.value || customFrom)} type="date" value={customFrom} /></label>
              <label>To<input min={customFrom} onChange={(event) => setCustomTo(event.currentTarget.value || customTo)} type="date" value={customTo} /></label>
            </div>
          )}

          {isLoading ? (
            <section className={styles.stateCard} aria-live="polite"><p>Loading your dashboard…</p></section>
          ) : loadError ? (
            <section className={styles.stateCard} role="alert">
              <h2>We couldn’t load your dashboard</h2>
              <p>{loadError}</p>
              <button className={styles.secondaryButton} onClick={() => void refresh()} type="button">Try again</button>
            </section>
          ) : (
            <>
              {isOrganizing ? (
                <>
                  <section aria-label="Organizing summary" className={styles.kpiGrid}>
                    <article className={`${styles.panel} ${styles.kpiCard}`}>
                      <header><span>Total expected</span><span className={`${styles.kpiIcon} ${styles.iconNeutral}`}><FiTarget aria-hidden="true" /></span></header>
                      <div><strong>{money(expectedInRange)}</strong><p>Due in {rangeLabel} · {organized.length} {organized.length === 1 ? "group" : "groups"}</p></div>
                    </article>
                    <article className={`${styles.panel} ${styles.kpiCard}`}>
                      <header><span>Total collected</span><span className={`${styles.kpiIcon} ${styles.iconSuccess}`}><FiCheckCircle aria-hidden="true" /></span></header>
                      <div>
                        <strong>{money(collectedInRange)}</strong>
                        {expectedInRange > 0
                          ? <p className={styles.kpiPositive}><FiTrendingUp aria-hidden="true" />{Math.round((collectedInRange / expectedInRange) * 1000) / 10}% collection rate</p>
                          : <p>No dues fell in this period</p>}
                      </div>
                    </article>
                    <article className={`${styles.panel} ${styles.kpiCard}`}>
                      <header><span>Outstanding</span><span className={`${styles.kpiIcon} ${styles.iconWarning}`}><FiClock aria-hidden="true" /></span></header>
                      <div><strong>{money(outstanding)}</strong><p className={membersOwing > 0 ? styles.kpiWarning : undefined}>{membersOwing > 0 ? `${membersOwing} ${membersOwing === 1 ? "member" : "members"} pending` : "Everyone is paid up"}</p></div>
                    </article>
                    <article className={`${styles.panel} ${styles.kpiCard}`}>
                      <header><span>Upcoming payouts</span><span className={`${styles.kpiIcon} ${styles.iconMint}`}><FiCalendar aria-hidden="true" /></span></header>
                      <div><strong>{money(upcomingTotal)}</strong><p>{upcomingPayouts[0] ? `Next: ${formatDate(upcomingPayouts[0].scheduledDate)}` : "None scheduled"}</p></div>
                    </article>
                  </section>

                  <section className={styles.insightsGrid}>
                    <CollectionTrendChart months={trendMonths} />

                    <article className={`${styles.panel} ${styles.circlesPanel}`} aria-labelledby="circles-title">
                      <header className={styles.panelHeader}>
                        <div>
                          <h2 id="circles-title">Organized circles ({organized.length})</h2>
                          <p>Collection progress &amp; member directories</p>
                        </div>
                        <Link className={styles.textLink} href="/groups?tab=organizing">View all<FiArrowRight aria-hidden="true" /></Link>
                      </header>
                      <ul className={styles.circleList}>
                        {organized.slice(0, 5).map((data) => {
                          const { expected, collected } = groupTotals(data);
                          const rate = expected > 0 ? Math.min(Math.round((collected / expected) * 100), 100) : 0;
                          const memberCount = data.members.filter((member) => member.status === "active" && member.role === "member").length;
                          return (
                            <li key={data.group.id}>
                              <div className={styles.circleMeta}>
                                <Link href={`/members/directory?groupId=${encodeURIComponent(data.group.id)}`}>
                                  {data.group.name}
                                  <small> · {memberCount} {memberCount === 1 ? "member" : "members"}{data.group.status === "paused" ? " · Paused" : data.group.status === "draft" ? " · Draft" : ""}</small>
                                </Link>
                                <span>{expected > 0 ? `${compactMoney(collected)} / ${compactMoney(expected)} (${rate}%)` : "No dues yet"}</span>
                              </div>
                              <span aria-label={`${data.group.name}: ${rate}% collected`} aria-valuemax={100} aria-valuemin={0} aria-valuenow={rate} className={styles.track} role="progressbar">
                                <i className={progressTone(rate, data.group.status)} style={{ width: `${rate}%` }} />
                              </span>
                            </li>
                          );
                        })}
                      </ul>
                    </article>
                  </section>
                </>
              ) : (
                <section className={`${styles.panel} ${styles.organizePrompt}`}>
                  <span className={styles.joinedIcon}><FiLayers aria-hidden="true" /></span>
                  <div>
                    <h2>You’re not organizing a circle yet</h2>
                    <p>Start an Ajo, Esusu or cooperative circle and your collections, payouts and members will show up here.</p>
                  </div>
                  <Link className={styles.primaryButton} href="/groups/new"><FiPlus aria-hidden="true" />Create group</Link>
                </section>
              )}

              {hasJoined && (
                <section aria-labelledby="joined-title" className={styles.joinedSection}>
                  <div className={styles.sectionHead}>
                    <div>
                      <h2 id="joined-title">Circles you’ve joined</h2>
                      <span className={styles.countBadge}>{joined.length}</span>
                    </div>
                    <Link className={styles.textLink} href="/groups?tab=joined">View all<FiArrowRight aria-hidden="true" /></Link>
                  </div>
                  <div className={styles.joinedGrid}>{joined.slice(0, 4).map(renderJoinedCard)}</div>
                </section>
              )}

              {isOrganizing && (
                <section className={styles.activityGrid}>
                  <article className={`${styles.panel} ${styles.transactionsPanel}`} aria-labelledby="transactions-title">
                    <header className={`${styles.panelHeader} ${styles.panelHeaderRule}`}>
                      <div>
                        <h2 id="transactions-title">Recent transactions</h2>
                        <p>Latest confirmed bank transfers and cash entries</p>
                      </div>
                      <Link className={styles.textLink} href="/transactions">Full ledger</Link>
                    </header>
                    <div className={styles.tableScroll}>
                      <table className={styles.dataTable}>
                        <thead>
                          <tr><th scope="col">Member</th><th scope="col">Group</th><th scope="col">Method</th><th className={styles.numeric} scope="col">Amount</th><th scope="col">Status</th></tr>
                        </thead>
                        <tbody>
                          {recentTransactions.map((record) => {
                            const partial = record.due && dueStatusById.get(record.due.id) === "partially_paid";
                            return (
                              <tr key={record.id}>
                                <td><span className={styles.memberName}>{record.member.fullName}</span>{record.reference && <small className={styles.reference}>{record.reference}</small>}</td>
                                <td className={styles.mutedCell}>{record.group.name}</td>
                                <td className={styles.mutedCell}>{record.paymentMethod === "bank_transfer" ? "Bank transfer" : record.paymentMethod === "cash" ? "Cash" : "Other"}</td>
                                <td className={styles.numeric}>{money(koboToNaira(record.amountKobo))}</td>
                                <td>
                                  {partial
                                    ? <span className={`${styles.pill} ${styles.pillDue}`}><FiPieChart aria-hidden="true" />Partially paid</span>
                                    : <span className={`${styles.pill} ${styles.pillPaid}`}><FiCheckCircle aria-hidden="true" />Paid</span>}
                                </td>
                              </tr>
                            );
                          })}
                          {recentTransactions.length === 0 && <tr><td className={styles.mutedCell} colSpan={5}>No contributions recorded yet.</td></tr>}
                        </tbody>
                      </table>
                    </div>
                  </article>

                  <div className={styles.rightRail}>
                    <article className={styles.panel} aria-labelledby="payouts-title">
                      <header className={styles.panelHeader}>
                        <h2 id="payouts-title">Upcoming payouts</h2>
                        <Link className={styles.textLink} href="/payouts">Schedule</Link>
                      </header>
                      <ul className={styles.payoutList}>
                        {upcomingPayouts.slice(0, 3).map((schedule) => (
                          <li key={schedule.id}>
                            <span><strong>{schedule.member.fullName}</strong><small>{schedule.group.name} · Pos #{schedule.payoutPosition}</small></span>
                            <span className={styles.payoutAmount}><strong>{money(koboToNaira(schedule.expectedAmountKobo))}</strong><small>{shortDate(schedule.scheduledDate)}</small></span>
                          </li>
                        ))}
                        {upcomingPayouts.length === 0 && <li className={styles.listEmpty}>No payouts scheduled.</li>}
                      </ul>
                    </article>

                    <article className={styles.panel} aria-labelledby="activity-title">
                      <header className={styles.panelHeader}><h2 id="activity-title">Recent activity</h2></header>
                      <ul className={styles.activityList}>
                        {activity.map((item) => (
                          <li key={item.key}>
                            <span aria-hidden="true" className={`${styles.dot} ${item.tone}`} />
                            <div><p>{item.text}</p><small>{relativeTime(item.time)}</small></div>
                          </li>
                        ))}
                        {activity.length === 0 && <li className={styles.listEmpty}>No activity yet.</li>}
                      </ul>
                    </article>
                  </div>
                </section>
              )}
            </>
          )}
        </div>
      )}
    </WorkspaceShell>
  );
}

export default Dashboard;
