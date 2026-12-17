"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  FiArrowDownRight,
  FiArrowUpRight,
  FiCheck,
  FiCheckCircle,
  FiCreditCard,
  FiDownload,
  FiLayers,
  FiLogOut,
  FiMenu,
  FiX,
} from "react-icons/fi";
import styles from "./member-portal.module.css";
import { getUserInitials, useAuth } from "../auth-provider";
import EmptyState from "../empty-state";
import {
  formatDate,
  koboToNaira,
  loadWorkspaceData,
  type GroupData,
} from "../../lib/workspace-data";

const memberLinks = [
  { label: "My Overview", href: "#overview", id: "overview" },
  { label: "My Groups", href: "#groups", id: "groups" },
  { label: "Contribution History", href: "#history", id: "history" },
];

const money = (amount: number) => new Intl.NumberFormat("en-NG", {
  style: "currency",
  currency: "NGN",
  maximumFractionDigits: 0,
}).format(amount);

function MemberPortal() {
  const { user, logout } = useAuth();
  const [workspaceData, setWorkspaceData] = useState<GroupData[] | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [activeSection, setActiveSection] = useState("overview");
  const [notice, setNotice] = useState("");
  const [menuOpen, setMenuOpen] = useState(false);
  const initials = getUserInitials(user?.fullName ?? "");

  const refreshWorkspaceData = useCallback(async () => {
    setIsLoading(true);
    setLoadError("");
    try {
      setWorkspaceData(await loadWorkspaceData());
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : "Unable to load your group data.");
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshWorkspaceData();
  }, [refreshWorkspaceData]);

  const myGroups = useMemo(() => {
    if (!user) return [];
    return (workspaceData ?? []).filter((data) =>
      data.members.some((membership) =>
        membership.status === "active" && membership.user.id === user.id,
      ),
    );
  }, [workspaceData, user]);
  const memberDues = myGroups.flatMap((data) =>
    data.dues.filter((due) => due.member.id === user?.id),
  );
  const memberContributions = myGroups.flatMap((data) =>
    data.contributions.filter((record) => record.member.id === user?.id && record.status === "confirmed"),
  );
  const memberPayouts = myGroups.flatMap((data) =>
    data.payoutSchedules.filter((schedule) => schedule.member.id === user?.id),
  );
  const totalContributed = memberContributions.reduce((sum, record) => sum + koboToNaira(record.amountKobo), 0);
  const outstanding = memberDues.reduce((sum, due) => {
    const paid = memberContributions
      .filter((record) => record.due?.id === due.id)
      .reduce((amount, record) => amount + koboToNaira(record.amountKobo), 0);
    return sum + Math.max(koboToNaira(due.expectedAmountKobo) - paid, 0);
  }, 0);
  const nextPayout = memberPayouts
    .filter((schedule) => ["scheduled", "due", "delayed"].includes(schedule.status))
    .sort((left, right) => left.scheduledDate.localeCompare(right.scheduledDate))[0];
  const showEmptyState = !isLoading && !loadError && myGroups.length === 0;

  async function signOut() {
    try {
      await logout();
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Unable to sign out.");
    }
  }

  function openSection(id: string) {
    setActiveSection(id);
    setMenuOpen(false);
  }

  function exportHistory() {
    const headings = ["Date", "Group", "Method", "Amount (NGN)", "Reference"];
    const rows = memberContributions.map((record) => [
      formatDate(record.recordedAt),
      record.group.name,
      record.paymentMethod.replaceAll("_", " "),
      String(koboToNaira(record.amountKobo)),
      record.reference ?? "",
    ]);
    const csv = [headings, ...rows].map((row) => row.map((cell) => `"${cell.replaceAll('"', '""')}"`).join(",")).join("\r\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "ajoflow-contribution-history.csv";
    anchor.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className={styles.portal}>
      {menuOpen && <button aria-label="Close member navigation" className={styles.scrim} onClick={() => setMenuOpen(false)} type="button" />}
      <aside className={`${styles.sidebar} ${menuOpen ? styles.sidebarOpen : ""}`}>
        <Link className={styles.brand} href="/member-portal" onClick={() => openSection("overview")}><span className={styles.brandMark}><FiLayers aria-hidden="true" /></span><strong>AjoFlow</strong></Link>
        <span className={styles.portalLabel}>Member Portal</span>
        <nav aria-label="Member navigation" className={styles.sideNavigation}>
          {memberLinks.map((item) => <a aria-current={activeSection === item.id ? "page" : undefined} className={`${styles.navLink} ${activeSection === item.id ? styles.navLinkActive : ""}`} href={item.href} key={item.id} onClick={() => openSection(item.id)}>{item.label}</a>)}
        </nav>
        <div className={styles.sidebarBottom}>
          <div className={styles.organization}><span className={styles.organizationIcon}><FiLayers aria-hidden="true" /></span><span><small>Groups</small><strong>{myGroups.length} active</strong></span></div>
          <Link className={styles.organizerLink} href="/dashboard"><FiArrowUpRight aria-hidden="true" /><span>Organizer workspace</span><FiArrowUpRight aria-hidden="true" /></Link>
        </div>
      </aside>

      <div className={styles.mainColumn}>
        <header className={styles.topbar}>
          <div className={styles.topbarStart}><button aria-label="Open member navigation" className={styles.menuButton} onClick={() => setMenuOpen(true)} type="button"><FiMenu aria-hidden="true" /></button><span className={styles.topbarContext}>Member Portal</span></div>
          <div className={styles.memberProfile}><button aria-label="Sign out" className={styles.bellButton} onClick={() => void signOut()} type="button"><FiLogOut aria-hidden="true" /></button><span className={styles.memberAvatar}>{initials}</span><span className={styles.memberName}><strong>{user?.fullName}</strong><small>Signed in</small></span></div>
        </header>

        <main className={styles.content}>
          {notice && <div className={styles.notice} role="status"><span>{notice}</span><button aria-label="Dismiss message" onClick={() => setNotice("")} type="button"><FiX aria-hidden="true" /></button></div>}
          {!showEmptyState && <section className={styles.welcome} id="overview">
            <div><span className={styles.eyebrow}>Member Portal</span><h1>Welcome, {user?.fullName.split(" ")[0]}</h1><p>View your group memberships, contribution history, and payout schedule.</p></div>
            <div className={styles.phoneChip}>{user?.phone ?? user?.email}</div>
          </section>}

          {isLoading ? <p role="status">Loading your group data…</p> : loadError ? (
            <section role="alert"><p>{loadError}</p><button className={styles.exportButton} onClick={() => void refreshWorkspaceData()} type="button">Try again</button></section>
          ) : showEmptyState ? <EmptyState
            icon={<FiLayers aria-hidden="true" />}
            title="You haven’t joined a savings group yet"
            description="When you join a group, your contribution dues, payout schedule, and confirmed receipts will appear here."
            primaryAction={<Link className={styles.emptyPrimary} href="/join">Join a group</Link>}
            secondaryAction={<Link className={styles.emptySecondary} href="/dashboard">Organizer workspace</Link>}
          /> : <>
            <section aria-label="Your savings summary" className={styles.metrics}>
              <article className={styles.metricCard}><span className={`${styles.metricIcon} ${styles.iconGreen}`}><FiArrowUpRight aria-hidden="true" /></span><span className={styles.metricLabel}>Total Contributed</span><strong>{money(totalContributed)}</strong><small>Across {myGroups.length} groups</small></article>
              <article className={styles.metricCard}><span className={`${styles.metricIcon} ${styles.iconAmber}`}><FiArrowDownRight aria-hidden="true" /></span><span className={styles.metricLabel}>Outstanding Obligation</span><strong>{money(outstanding)}</strong><small>{memberDues.filter((due) => due.status === "overdue").length} overdue dues</small></article>
              <article className={styles.metricCard}><span className={`${styles.metricIcon} ${styles.iconBlue}`}><FiCreditCard aria-hidden="true" /></span><span className={styles.metricLabel}>Next Payout Position</span><strong>{nextPayout ? `#${nextPayout.payoutPosition} · ${money(koboToNaira(nextPayout.expectedAmountKobo))}` : "Not scheduled"}</strong><small>{nextPayout ? formatDate(nextPayout.scheduledDate) : "No upcoming payout"}</small></article>
              <article className={styles.metricCard}><span className={`${styles.metricIcon} ${styles.iconPurple}`}><FiCheckCircle aria-hidden="true" /></span><span className={styles.metricLabel}>Confirmed Receipts</span><strong>{memberContributions.length}</strong><small>{memberContributions.at(0)?.reference ?? "No receipt references"}</small></article>
            </section>

            <section className={styles.groupsSection} id="groups">
              <div className={styles.sectionHeading}><div><h2>My Savings Groups</h2><p>Contribution status and payout position by group.</p></div><span className={styles.countPill}>{myGroups.length} active groups</span></div>
              <div className={styles.groupGrid}>
                {myGroups.map((data) => {
                  const dues = data.dues.filter((due) => due.member.id === user?.id);
                  const contributions = data.contributions.filter((record) => record.member.id === user?.id && record.status === "confirmed");
                  const expected = dues.reduce((sum, due) => sum + koboToNaira(due.expectedAmountKobo), 0);
                  const paid = contributions.reduce((sum, record) => sum + koboToNaira(record.amountKobo), 0);
                  const payout = data.payoutSchedules.find((schedule) => schedule.member.id === user?.id && ["scheduled", "due", "delayed"].includes(schedule.status));
                  const frequency = dues[0]?.plan.frequency ?? "—";
                  return <article className={styles.groupCard} key={data.group.id}>
                    <div className={styles.groupHeader}><span className={`${styles.groupMark} ${styles.groupMarkMint}`}><FiLayers aria-hidden="true" /></span><span className={paid >= expected && expected > 0 ? styles.statusPaid : styles.statusDue}>{paid >= expected && expected > 0 ? "Paid this cycle" : `${money(Math.max(expected - paid, 0))} outstanding`}</span></div>
                    <h3>{data.group.name}</h3><p className={styles.groupMeta}>{frequency} contributions</p>
                    <div className={styles.groupProgress}><div><span>Contributed</span><strong>{money(paid)} <small>/ {money(expected)}</small></strong></div><span className={styles.progressTrack}><i style={{ width: `${expected ? Math.min((paid / expected) * 100, 100) : 0}%` }} /></span></div>
                    <div className={styles.payoutPosition}><span><small>Your payout position</small><strong>{payout ? `#${payout.payoutPosition} · ${formatDate(payout.scheduledDate)}` : "Not scheduled"}</strong></span><b>{payout ? money(koboToNaira(payout.expectedAmountKobo)) : "—"}</b></div>
                  </article>;
                })}
              </div>
            </section>

            <section className={styles.historyCard} id="history" aria-labelledby="history-title">
              <header className={styles.sectionHeading}><div><h2 id="history-title">Contribution History &amp; Receipts</h2><p>Payments confirmed by your organizers.</p></div><button className={styles.exportButton} disabled={!memberContributions.length} onClick={exportHistory} type="button"><FiDownload aria-hidden="true" />Export history</button></header>
              <div className={styles.tableScroll}><table><thead><tr><th scope="col">Date</th><th scope="col">Group</th><th scope="col">Method</th><th className={styles.amount} scope="col">Amount</th><th scope="col">Status</th><th scope="col">Receipt</th></tr></thead><tbody>{memberContributions.map((record) => <tr key={record.id}><td>{formatDate(record.recordedAt)}</td><td><strong>{record.group.name}</strong></td><td>{record.paymentMethod.replaceAll("_", " ")}</td><td className={styles.amount}>{money(koboToNaira(record.amountKobo))}</td><td><span className={styles.paidPill}><FiCheck aria-hidden="true" />Paid</span></td><td>{record.reference ?? "—"}</td></tr>)}{!memberContributions.length && <tr><td colSpan={6}>No confirmed contributions recorded yet.</td></tr>}</tbody></table></div>
            </section>
          </>}
        </main>
      </div>
    </div>
  );
}

export default MemberPortal;
