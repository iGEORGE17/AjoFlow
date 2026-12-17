"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  FiActivity,
  FiArrowUpRight,
  FiBarChart2,
  FiBell,
  FiCalendar,
  FiClock,
  FiCreditCard,
  FiDollarSign,
  FiFileText,
  FiGrid,
  FiHelpCircle,
  FiLayers,
  FiLogOut,
  FiMenu,
  FiMoreHorizontal,
  FiSearch,
  FiSettings,
  FiShield,
  FiTrendingUp,
  FiUsers,
  FiX,
} from "react-icons/fi";
import styles from "./dashboard.module.css";
import { getUserInitials, useAuth } from "../auth-provider";
import EmptyState from "../empty-state";
import {
  formatDate,
  koboToNaira,
  loadWorkspaceData,
  type GroupData,
} from "../../lib/workspace-data";

type Transaction = {
  id: string;
  member: string;
  group: string;
  method: string;
  amount: number;
  status: "Paid" | "Partially Paid" | "Overdue";
};

const navigation = [
  { label: "Overview", icon: <FiGrid aria-hidden="true" /> },
  { label: "My Groups", icon: <FiLayers aria-hidden="true" /> },
  { label: "Members", icon: <FiUsers aria-hidden="true" /> },
  { label: "Contributions", icon: <FiDollarSign aria-hidden="true" /> },
  { label: "Payouts", icon: <FiCreditCard aria-hidden="true" /> },
  { label: "Transactions", icon: <FiActivity aria-hidden="true" /> },
  { label: "Reports", icon: <FiBarChart2 aria-hidden="true" /> },
  { label: "Notifications", icon: <FiBell aria-hidden="true" />, badge: "4" },
];

const secondaryNavigation = [
  { label: "Subscription", icon: <FiCreditCard aria-hidden="true" /> },
  { label: "Settings", icon: <FiSettings aria-hidden="true" /> },
  { label: "Help & support", icon: <FiHelpCircle aria-hidden="true" /> },
];

const statusStyles: Record<Transaction["status"], string | undefined> = {
  Paid: styles.statusPaid,
  "Partially Paid": styles.statusPartiallyPaid,
  Overdue: styles.statusOverdue,
};

const money = (amount: number) =>
  new Intl.NumberFormat("en-NG", {
    style: "currency",
    currency: "NGN",
    maximumFractionDigits: 0,
  }).format(amount);

function Dashboard() {
  const { user, logout } = useAuth();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [notice, setNotice] = useState("");
  const [workspaceData, setWorkspaceData] = useState<GroupData[] | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const initials = getUserInitials(user?.fullName ?? "");
  const firstName = user?.fullName?.trim().split(/\s+/)[0] || "there";

  const refreshWorkspaceData = useCallback(async () => {
    setIsLoading(true);
    setLoadError("");
    try {
      setWorkspaceData(await loadWorkspaceData());
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : "Unable to load dashboard data.");
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshWorkspaceData();
  }, [refreshWorkspaceData]);

  const groups = useMemo(
    () =>
      (workspaceData ?? []).map(({ group, members, dues, contributions }) => ({
        id: group.id,
        name: group.name,
        expected: dues
          .filter((due) => due.status !== "waived" && due.status !== "cancelled")
          .reduce((sum, due) => sum + koboToNaira(due.expectedAmountKobo), 0),
        collected: contributions
          .filter((record) => record.status === "confirmed")
          .reduce((sum, record) => sum + koboToNaira(record.amountKobo), 0),
        members: members.filter((member) => member.status === "active").length,
      })),
    [workspaceData],
  );
  const expectedTotal = groups.reduce((sum, group) => sum + group.expected, 0);
  const collectedTotal = groups.reduce((sum, group) => sum + group.collected, 0);
  const dues = (workspaceData ?? []).flatMap((item) => item.dues);
  const contributionRecords = (workspaceData ?? []).flatMap((item) => item.contributions);
  const payoutSchedules = (workspaceData ?? []).flatMap((item) => item.payoutSchedules);
  const outstandingTotal = dues.reduce((sum, due) => {
    if (due.status === "waived" || due.status === "cancelled") return sum;
    const paid = contributionRecords
      .filter((record) => record.due?.id === due.id && record.status === "confirmed")
      .reduce((amount, record) => amount + koboToNaira(record.amountKobo), 0);
    return sum + Math.max(koboToNaira(due.expectedAmountKobo) - paid, 0);
  }, 0);
  const upcomingPayouts = payoutSchedules
    .filter((payout) => ["scheduled", "due", "delayed"].includes(payout.status))
    .sort((left, right) => left.scheduledDate.localeCompare(right.scheduledDate))
    .slice(0, 5)
    .map((payout) => ({
      name: payout.member.fullName,
      group: payout.group.name,
      position: payout.payoutPosition,
      amount: koboToNaira(payout.expectedAmountKobo),
      date: formatDate(payout.scheduledDate),
    }));
  const recentTransactions: Transaction[] = contributionRecords
    .filter((record) => record.status === "confirmed")
    .sort((left, right) => right.recordedAt.localeCompare(left.recordedAt))
    .slice(0, 5)
    .map((record) => ({
      id: record.reference ?? record.id,
      member: record.member.fullName,
      group: record.group.name,
      method: record.paymentMethod.replace("_", " "),
      amount: koboToNaira(record.amountKobo),
      status: "Paid",
    }));
  const activityItems = [
    ...contributionRecords
      .filter((record) => record.status === "confirmed")
      .map((record) => ({
      text: `Contribution recorded for ${record.member.fullName} · ${record.group.name}`,
      time: record.recordedAt,
      })),
    ...(workspaceData ?? []).flatMap(({ payoutRecords, group }) =>
      payoutRecords.map((record) => ({
        text: `Payout recorded for ${record.schedule.member.fullName} · ${group.name}`,
        time: record.paymentDate,
      })),
    ),
  ]
    .sort((left, right) => right.time.localeCompare(left.time))
    .slice(0, 4);

  async function signOut() {
    try {
      await logout();
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Unable to sign out.");
    }
  }

  function selectNavigation(label: string) {
    setSidebarOpen(false);
    if (label === "Overview") {
      setNotice("");
      return;
    }
    setNotice(`${label} is not available in this dashboard preview yet.`);
  }

  function showNotifications() {
    setNotice("You have 4 unread notifications in this preview.");
  }

  return (
    <div className={styles.appShell}>
      {sidebarOpen && (
        <button
          className={styles.mobileScrim}
          type="button"
          onClick={() => setSidebarOpen(false)}
          aria-label="Close navigation"
        />
      )}

      <aside className={`${styles.sidebar} ${sidebarOpen ? styles.sidebarOpen : ""}`}>
        <div className={styles.sidebarTop}>
          <Link className={styles.brand} href="/dashboard" onClick={() => setSidebarOpen(false)}>
            <span className={styles.brandMark}>
              <FiLayers aria-hidden="true" />
            </span>
            <span className={styles.brandText}>
              <strong>AjoFlow</strong>
              <span>Organizer Overview</span>
            </span>
          </Link>
          <button
            className={styles.closeSidebarButton}
            type="button"
            onClick={() => setSidebarOpen(false)}
            aria-label="Close navigation"
          >
            <FiX aria-hidden="true" />
          </button>

          <nav className={styles.primaryNav} aria-label="Primary navigation">
            {navigation.map((item) => {
              const content = (
                <>
                  <span className={styles.navIcon}>{item.icon}</span>
                  <span>{item.label}</span>
                  {"badge" in item && <span className={styles.navBadge}>{item.badge}</span>}
                </>
              );

              if (item.label === "Overview") {
                return (
                  <Link
                    aria-current="page"
                    className={`${styles.navItem} ${styles.navItemActive}`}
                    href="/dashboard"
                    key={item.label}
                    onClick={() => setSidebarOpen(false)}
                  >
                    {content}
                  </Link>
                );
              }

              if (item.label === "My Groups") {
                return (
                  <Link
                    className={styles.navItem}
                    href="/groups"
                    key={item.label}
                    onClick={() => setSidebarOpen(false)}
                  >
                    {content}
                  </Link>
                );
              }

              if (item.label === "Members" || item.label === "Contributions" || item.label === "Payouts" || item.label === "Transactions" || item.label === "Reports" || item.label === "Notifications") {
                return (
                  <Link
                    className={styles.navItem}
                    href={item.label === "Members" ? "/members" : item.label === "Contributions" ? "/contributions" : item.label === "Payouts" ? "/payouts" : item.label === "Transactions" ? "/transactions" : item.label === "Reports" ? "/reports" : "/notifications"}
                    key={item.label}
                    onClick={() => setSidebarOpen(false)}
                  >
                    {content}
                  </Link>
                );
              }

              return (
                <button
                  className={styles.navItem}
                  key={item.label}
                  type="button"
                  onClick={() => selectNavigation(item.label)}
                >
                  {content}
                </button>
              );
            })}
          </nav>

          <div className={styles.navDivider} />

          <nav className={styles.secondaryNav} aria-label="Account navigation">
            {secondaryNavigation.map((item) => item.label === "Subscription" || item.label === "Settings" || item.label === "Help & support" ? (
              <Link className={styles.navItem} href={item.label === "Subscription" ? "/subscription" : item.label === "Settings" ? "/settings" : "/help"} key={item.label} onClick={() => setSidebarOpen(false)}>
                <span className={styles.navIcon}>{item.icon}</span><span>{item.label}</span>
              </Link>
            ) : (
              <button className={styles.navItem} key={item.label} onClick={() => selectNavigation(item.label)} type="button">
                <span className={styles.navIcon}>{item.icon}</span><span>{item.label}</span>
              </button>
            ))}
          </nav>
        </div>

        <div className={styles.sidebarBottom}>
          <div className={styles.planCard}>
            <div className={styles.planTitleRow}>
              <span className={styles.planIcon}><FiShield aria-hidden="true" /></span>
              <span>
                <strong>Starter Plan · Free</strong>
                <small>Workspace plan</small>
              </span>
            </div>
            <Link href="/subscription" onClick={() => setSidebarOpen(false)}>
              Manage plan <FiArrowUpRight aria-hidden="true" />
            </Link>
          </div>
          <div className={styles.profileRow}>
            <span className={styles.avatar}>{initials}</span>
            <span className={styles.profileText}>
              <strong>{user?.fullName}</strong>
              <small>{user?.email ?? user?.phone}</small>
            </span>
            <button
              className={styles.profileMenuButton}
              type="button"
              onClick={() => void signOut()}
              aria-label="Sign out"
            >
              <FiLogOut aria-hidden="true" />
            </button>
          </div>
        </div>
      </aside>

      <div className={styles.mainColumn}>
        <header className={styles.topBar}>
          <div className={styles.topBarLeft}>
            <button
              className={styles.menuButton}
              type="button"
              onClick={() => setSidebarOpen(true)}
              aria-label="Open navigation"
            >
              <FiMenu aria-hidden="true" />
            </button>
            <nav className={styles.breadcrumb} aria-label="Breadcrumb">
              <Link href="/dashboard">Workspace</Link>
              <span aria-hidden="true">/</span>
              <span>Overview</span>
            </nav>
          </div>

          <div className={styles.topBarRight}>
            <label className={styles.searchBox}>
              <FiSearch aria-hidden="true" />
              <input aria-label="Search dashboard" placeholder="Search" />
              <kbd>⌘ K</kbd>
            </label>
            <Link
              className={styles.notificationButton}
              href="/notifications"
              aria-label="Notifications, 4 unread"
            >
              <FiBell aria-hidden="true" />
              <span />
            </Link>
            <button
              className={styles.topAvatar}
              type="button"
              onClick={() => void signOut()}
              aria-label="Sign out"
            >
              {initials}
            </button>
          </div>
        </header>

        <main className={styles.dashboardMain}>
          {notice && (
            <div className={styles.notice} role="status" aria-live="polite">
              <span>{notice}</span>
              <button type="button" onClick={() => setNotice("")} aria-label="Dismiss message">
                <FiX aria-hidden="true" />
              </button>
            </div>
          )}

          {(isLoading || loadError || groups.length > 0) && <section className={styles.welcomeHeader}>
            <div>
              <h1>Good morning, {firstName}</h1>
              <p>Here’s what’s happening with your savings groups.</p>
            </div>
          </section>}

          {isLoading ? (
            <p role="status">Loading dashboard data…</p>
          ) : loadError ? (
            <section role="alert">
              <p>{loadError}</p>
              <button onClick={() => void refreshWorkspaceData()} type="button">Retry</button>
            </section>
          ) : groups.length === 0 ? (
            <EmptyState
              icon={<FiLayers aria-hidden="true" />}
              title="Your dashboard is ready for its first savings group"
              description="Create a group to start inviting members, tracking contributions, and planning payouts."
              primaryAction={<Link className={styles.dashboardEmptyAction} href="/groups">Create a group <FiArrowUpRight aria-hidden="true" /></Link>}
              secondaryAction={<Link className={styles.dashboardEmptySecondary} href="/groups">Explore My Groups</Link>}
            />
          ) : (
          <>
          <section className={styles.kpiGrid} aria-label="Financial summary">
            <article className={styles.kpiCard}>
              <div className={styles.kpiTop}>
                <span>Total expected</span>
                <span className={`${styles.kpiIcon} ${styles.iconForest}`}><FiCalendar aria-hidden="true" /></span>
              </div>
              <strong className={styles.kpiValue}>{money(expectedTotal)}</strong>
              <span className={styles.kpiFootnote}>Across {groups.length} groups</span>
            </article>
            <article className={styles.kpiCard}>
              <div className={styles.kpiTop}>
                <span>Total collected</span>
                <span className={`${styles.kpiIcon} ${styles.iconGreen}`}><FiTrendingUp aria-hidden="true" /></span>
              </div>
              <strong className={styles.kpiValue}>{money(collectedTotal)}</strong>
              <span className={styles.kpiFootnote}><span className={styles.positiveDot} />{expectedTotal ? `${Math.round((collectedTotal / expectedTotal) * 100)}% collection rate` : "No dues recorded"}</span>
            </article>
            <article className={styles.kpiCard}>
              <div className={styles.kpiTop}>
                <span>Outstanding</span>
                <span className={`${styles.kpiIcon} ${styles.iconAmber}`}><FiClock aria-hidden="true" /></span>
              </div>
              <strong className={styles.kpiValue}>{money(outstandingTotal)}</strong>
              <span className={styles.kpiFootnote}>{dues.filter((due) => due.status !== "paid" && due.status !== "waived" && due.status !== "cancelled").length} dues outstanding</span>
            </article>
            <article className={styles.kpiCard}>
              <div className={styles.kpiTop}>
                <span>Upcoming payouts</span>
                <span className={`${styles.kpiIcon} ${styles.iconMint}`}><FiCreditCard aria-hidden="true" /></span>
              </div>
              <strong className={styles.kpiValue}>{money(upcomingPayouts.reduce((sum, payout) => sum + payout.amount, 0))}</strong>
              <span className={styles.kpiFootnote}>{upcomingPayouts[0] ? `Next: ${upcomingPayouts[0].date}` : "No upcoming payouts"}</span>
            </article>
          </section>

          <section className={styles.insightsGrid}>
            <article className={styles.panel} aria-labelledby="trend-title">
              <header className={styles.panelHeader}>
                <div>
                  <h2 id="trend-title">Collection by group</h2>
                  <p>Database-recorded contributions against active dues</p>
                </div>
              </header>
              <div className={styles.groupList}>
                {groups.map((group) => {
                  const progress = group.expected
                    ? Math.min(Math.round((group.collected / group.expected) * 100), 100)
                    : 0;
                  return (
                    <div className={styles.groupItem} key={group.id}>
                      <div className={styles.groupMeta}>
                        <strong>{group.name}</strong>
                        <span>{money(group.collected)} / {money(group.expected)}</span>
                      </div>
                      <div className={styles.progressRow}>
                        <div className={styles.groupProgressTrack} role="progressbar" aria-label={`${group.name} collection progress`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress}>
                          <span style={{ width: `${progress}%` }} />
                        </div>
                        <span className={styles.progressPercent}>{progress}%</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </article>

            <article className={styles.panel} aria-labelledby="groups-title">
              <header className={styles.panelHeader}>
                <div>
                  <h2 id="groups-title">Group performance</h2>
                  <p>Cycle collection progress by group</p>
                </div>
                <Link className={styles.textAction} href="/groups">
                  View all <FiArrowUpRight aria-hidden="true" />
                </Link>
              </header>
              <div className={styles.groupList}>
                {groups.map((group) => {
                  const progress = group.expected
                    ? Math.min(Math.round((group.collected / group.expected) * 100), 100)
                    : 0;
                  return (
                    <div className={styles.groupItem} key={group.name}>
                      <div className={styles.groupMeta}>
                        <strong>{group.name}</strong>
                        <span>{money(group.collected)} / {money(group.expected)}</span>
                      </div>
                      <div className={styles.progressRow}>
                        <div
                          className={styles.groupProgressTrack}
                          role="progressbar"
                          aria-label={`${group.name} collection progress`}
                          aria-valuemin={0}
                          aria-valuemax={100}
                          aria-valuenow={progress}
                        >
                          <span style={{ width: `${progress}%` }} />
                        </div>
                        <span className={styles.progressPercent}>{progress}%</span>
                      </div>
                    </div>
                  );
                })}
              </div>
              <div className={styles.groupSummary}>
                <span><FiUsers aria-hidden="true" />{groups.reduce((sum, group) => sum + group.members, 0)} members across your groups</span>
                <Link href="/groups" aria-label="Open all groups">
                  <FiMoreHorizontal aria-hidden="true" />
                </Link>
              </div>
            </article>
          </section>

          <section className={styles.activityGrid}>
            <article className={`${styles.panel} ${styles.transactionsPanel}`} aria-labelledby="transactions-title">
              <header className={styles.panelHeader}>
                <div>
                  <h2 id="transactions-title">Recent transactions</h2>
                  <p>Latest confirmed bank transfers and cash entries</p>
                </div>
                <Link className={styles.textAction} href="/transactions">
                  Full ledger <FiArrowUpRight aria-hidden="true" />
                </Link>
              </header>
              <div className={styles.tableScroll}>
                <table className={styles.transactionTable}>
                  <thead>
                    <tr>
                      <th scope="col">Member</th>
                      <th scope="col">Group</th>
                      <th scope="col">Method</th>
                      <th scope="col">Amount</th>
                      <th scope="col">Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {recentTransactions.map((transaction) => (
                      <tr key={transaction.id}>
                        <td>
                          <span className={styles.transactionMember}>{transaction.member}</span>
                          <span className={styles.transactionId}>{transaction.id}</span>
                        </td>
                        <td>{transaction.group}</td>
                        <td>{transaction.method}</td>
                        <td className={styles.amountCell}>{money(transaction.amount)}</td>
                        <td>
                          <span className={`${styles.statusBadge} ${statusStyles[transaction.status] ?? ""}`}>
                            {transaction.status}
                          </span>
                        </td>
                      </tr>
                    ))}
                    {!recentTransactions.length && <tr><td colSpan={5}>No contribution records yet.</td></tr>}
                  </tbody>
                </table>
              </div>
            </article>

            <div className={styles.rightRail}>
              <article className={styles.panel} aria-labelledby="payouts-title">
                <header className={styles.panelHeader}>
                  <div>
                    <h2 id="payouts-title">Upcoming payouts</h2>
                    <p>Schedule</p>
                  </div>
                  <Link className={styles.iconAction} href="/payouts" aria-label="View payout options">
                    <FiMoreHorizontal aria-hidden="true" />
                  </Link>
                </header>
                <div className={styles.payoutList}>
                  {upcomingPayouts.map((payout) => (
                    <div className={styles.payoutItem} key={`${payout.name}-${payout.date}`}>
                      <span className={styles.payoutAvatar}>{payout.name.split(" ").map((part) => part[0]).join("")}</span>
                      <span className={styles.payoutDetails}>
                        <strong>{payout.name}</strong>
                        <small>{payout.group} · Pos #{payout.position}</small>
                      </span>
                      <span className={styles.payoutAmount}>
                        <strong>{money(payout.amount)}</strong>
                        <small>{payout.date}</small>
                      </span>
                    </div>
                  ))}
                  {!upcomingPayouts.length && <p>No upcoming payouts.</p>}
                </div>
              </article>

              <article className={styles.panel} aria-labelledby="activity-title">
                <header className={styles.panelHeader}>
                  <div>
                    <h2 id="activity-title">Recent activity</h2>
                  </div>
                  <button className={styles.iconAction} type="button" onClick={showNotifications} aria-label="More activity options">
                    <FiMoreHorizontal aria-hidden="true" />
                  </button>
                </header>
                <div className={styles.activityList}>
                  {activityItems.map((activity) => (
                    <div className={styles.activityItem} key={`${activity.text}-${activity.time}`}>
                      <span className={styles.activityIcon}><FiFileText aria-hidden="true" /></span>
                      <span className={styles.activityDetails}>
                        <strong>{activity.text}</strong>
                        <small>{formatDate(activity.time)}</small>
                      </span>
                    </div>
                  ))}
                  {!activityItems.length && <p>No recent activity.</p>}
                </div>
              </article>
            </div>
          </section>
          </>
          )}
        </main>
      </div>

    </div>
  );
}

export default Dashboard;
