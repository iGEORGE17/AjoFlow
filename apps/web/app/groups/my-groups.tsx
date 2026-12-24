"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  FiActivity,
  FiArrowRight,
  FiArrowUpRight,
  FiBarChart2,
  FiBell,
  FiCalendar,
  FiCheckCircle,
  FiClock,
  FiCreditCard,
  FiCopy,
  FiDollarSign,
  FiGrid,
  FiHelpCircle,
  FiInfo,
  FiKey,
  FiLayers,
  FiLogOut,
  FiMenu,
  FiPlus,
  FiRepeat,
  FiSearch,
  FiShare2,
  FiSettings,
  FiShield,
  FiShoppingBag,
  FiUserPlus,
  FiUsers,
  FiX,
} from "react-icons/fi";
import styles from "./groups.module.css";
import { getUserInitials, useAuth } from "../auth-provider";
import { EmptyStateStage } from "../empty-state";
import { formatDate, koboToNaira } from "../../lib/workspace-data";
import {
  frequencyLabels,
  loadMembershipData,
  money,
  summarizeMembership,
  type MembershipData,
} from "../../lib/membership";
import { apiFetch } from "../../lib/api-fetch";
import { badgeText, useUnreadNotificationCount } from "../../lib/notifications";
import { usePlanLabel } from "../../lib/billing";

type GroupStatus = "Draft" | "Active" | "Paused" | "Completed" | "Archived";
type GroupType =
  | "Rotating Ajo"
  | "Fixed Savings"
  | "General Contribution"
  | "Cooperative Contribution";
type SavingsGroup = {
  id: string;
  name: string;
  type: GroupType;
  description?: string;
  status: GroupStatus;
  startDate: string | null;
  endDate: string | null;
  createdAt: string;
  inviteCode: string;
  createdByMe: boolean;
  organizerName: string;
};

type GroupsTab = "organizing" | "joined";

/** A joined group's member-only figures, or "error" when they failed to load. */
type JoinedDetails = MembershipData | "error";

type ApiMembership = { groupId: string; role: "member" | "organizer" };

type ApiGroup = {
  id: string;
  name: string;
  description: string | null;
  groupType: "rotational_ajo" | "fixed_savings" | "general_contribution" | "cooperative";
  status: "draft" | "active" | "paused" | "completed" | "archived";
  startDate: string | null;
  endDate: string | null;
  createdAt: string;
  inviteCode: string;
  /** True when the signed-in user created this group. */
  createdByMe: boolean;
  createdBy: { fullName: string } | null;
};

type BusinessAccess = {
  id: string;
  membershipRole: "owner" | "admin" | "staff" | "viewer";
};

type ApiEnvelope<T> = {
  success: boolean;
  data: T;
  error?: { message?: string };
};

async function requestApi<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await apiFetch(`/api/v1/${path}`, {
    ...init,
    headers: {
      ...(init?.body ? { "Content-Type": "application/json" } : {}),
      ...init?.headers,
    },
    credentials: "same-origin",
  });
  const result = (await response.json()) as ApiEnvelope<T>;
  if (!response.ok || !result.success) {
    throw new Error(
      result.error?.message ?? `Request failed with HTTP ${response.status}`,
    );
  }
  return result.data;
}

const groupTypeLabels: Record<ApiGroup["groupType"], GroupType> = {
  rotational_ajo: "Rotating Ajo",
  fixed_savings: "Fixed Savings",
  general_contribution: "General Contribution",
  cooperative: "Cooperative Contribution",
};

const groupStatusLabels: Record<ApiGroup["status"], GroupStatus> = {
  draft: "Draft",
  active: "Active",
  paused: "Paused",
  completed: "Completed",
  archived: "Archived",
};

function formatGroupDate(value: string | null): string {
  if (!value) return "Not set";
  return new Intl.DateTimeFormat("en-NG", { dateStyle: "medium" }).format(
    new Date(`${value.slice(0, 10)}T00:00:00`),
  );
}

const mainNavigation = [
  { label: "Overview", icon: <FiGrid aria-hidden="true" /> },
  { label: "My Groups", icon: <FiLayers aria-hidden="true" /> },
  { label: "Contributions", icon: <FiDollarSign aria-hidden="true" /> },
  { label: "Payouts", icon: <FiCreditCard aria-hidden="true" /> },
  { label: "Transactions", icon: <FiActivity aria-hidden="true" /> },
  { label: "Reports", icon: <FiBarChart2 aria-hidden="true" /> },
  { label: "Notifications", icon: <FiBell aria-hidden="true" /> },
];

const accountNavigation = [
  { label: "Subscription", icon: <FiCreditCard aria-hidden="true" /> },
  { label: "Settings", icon: <FiSettings aria-hidden="true" /> },
  { label: "Help & support", icon: <FiHelpCircle aria-hidden="true" /> },
];

const groupTypeOptions: GroupType[] = [
  "Rotating Ajo",
  "Fixed Savings",
  "General Contribution",
  "Cooperative Contribution",
];
function groupTypeIcon(type: GroupType) {
  if (type === "Fixed Savings") return <FiShoppingBag aria-hidden="true" />;
  if (type === "Cooperative Contribution") return <FiUsers aria-hidden="true" />;
  return <FiRepeat aria-hidden="true" />;
}

function readRequestedTab(): GroupsTab | null {
  const tab = new URLSearchParams(window.location.search).get("tab");
  return tab === "organizing" || tab === "joined" ? tab : null;
}

const statusOptions: Array<GroupStatus | "All statuses"> = [
  "All statuses",
  "Draft",
  "Active",
  "Paused",
  "Completed",
  "Archived",
];
function MyGroups() {
  const { user, logout } = useAuth();
  const unreadCount = useUnreadNotificationCount();
  const planLabel = usePlanLabel();
  const [groups, setGroups] = useState<SavingsGroup[]>([]);
  const [memberships, setMemberships] = useState<ApiMembership[]>([]);
  const [joinedDetails, setJoinedDetails] = useState<Record<string, JoinedDetails>>({});
  const [businesses, setBusinesses] = useState<BusinessAccess[]>([]);
  const [businessesLoaded, setBusinessesLoaded] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [tab, setTab] = useState<GroupsTab>("organizing");
  const [typeFilter, setTypeFilter] = useState<GroupType | "All types">("All types");
  const [statusFilter, setStatusFilter] = useState<GroupStatus | "All statuses">("All statuses");
  const [searchQuery, setSearchQuery] = useState("");
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [notice, setNotice] = useState("");
  const initials = getUserInitials(user?.fullName ?? "");
  const creatableBusiness = businesses.find((business) =>
    ["owner", "admin", "staff"].includes(business.membershipRole),
  );
  // Someone with no business yet can still start a group: /groups/new sets one
  // up first. Only people whose every business role is view-only cannot.
  const canCreateGroups = Boolean(creatableBusiness) || (businessesLoaded && businesses.length === 0);

  // Organizing holds the groups this user created; Joined holds the groups
  // someone else created that this user is an active member of.
  const organizingGroups = useMemo(() => groups.filter((group) => group.createdByMe), [groups]);
  const membershipRoles = useMemo(
    () => new Map(memberships.map((membership) => [membership.groupId, membership.role])),
    [memberships],
  );
  const joinedGroups = useMemo(
    () => groups.filter((group) => !group.createdByMe && membershipRoles.has(group.id)),
    [groups, membershipRoles],
  );
  const showWelcomeEmptyState = !isLoading && !loadError && organizingGroups.length === 0 && joinedGroups.length === 0;

  const loadGroups = useCallback(async () => {
    setIsLoading(true);
    setLoadError("");
    try {
      const [apiGroups, apiMemberships] = await Promise.all([
        requestApi<ApiGroup[]>("groups"),
        requestApi<ApiMembership[]>("groups/memberships"),
      ]);
      const loadedGroups = apiGroups.map((group) => ({
        id: group.id,
        name: group.name,
        description: group.description ?? undefined,
        type: groupTypeLabels[group.groupType],
        status: groupStatusLabels[group.status],
        startDate: group.startDate,
        endDate: group.endDate,
        createdAt: group.createdAt,
        inviteCode: group.inviteCode,
        createdByMe: group.createdByMe,
        organizerName: group.createdBy?.fullName ?? "your organizer",
      }));
      setGroups(loadedGroups);
      setMemberships(apiMemberships);
      const hasOrganizing = loadedGroups.some((group) => group.createdByMe);
      const joinedIds = new Set(apiMemberships.map((membership) => membership.groupId));
      const hasJoined = loadedGroups.some((group) => !group.createdByMe && joinedIds.has(group.id));
      // Open the tab the link asked for; otherwise Organizing, unless this
      // person only belongs to groups as a member.
      setTab(readRequestedTab() ?? (!hasOrganizing && hasJoined ? "joined" : "organizing"));
      try {
        setBusinesses(await requestApi<BusinessAccess[]>("businesses"));
        setBusinessesLoaded(true);
      } catch {
        setBusinesses([]);
        setNotice("Group creation is unavailable because business access could not be verified.");
      }
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : "Unable to load your groups.");
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadGroups();
  }, [loadGroups]);

  // Each joined card shows the member's own plan, payout slot and balance.
  // A group missing from joinedDetails is still loading.
  const requestedDetails = useRef(new Set<string>());
  useEffect(() => {
    for (const group of joinedGroups) {
      if (requestedDetails.current.has(group.id)) continue;
      requestedDetails.current.add(group.id);
      loadMembershipData(group.id)
        .then((data) => setJoinedDetails((current) => ({ ...current, [group.id]: data })))
        .catch(() => setJoinedDetails((current) => ({ ...current, [group.id]: "error" })));
    }
  }, [joinedGroups]);

  function selectTab(next: GroupsTab) {
    setTab(next);
    const url = new URL(window.location.href);
    url.searchParams.set("tab", next);
    window.history.replaceState(window.history.state, "", url);
  }

  async function signOut() {
    try {
      await logout();
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Unable to sign out.");
    }
  }

  const tabGroups = tab === "organizing" ? organizingGroups : joinedGroups;
  const filteredGroups = useMemo(
    () =>
      tabGroups.filter((group) => {
        const matchesType = typeFilter === "All types" || group.type === typeFilter;
        const matchesStatus = statusFilter === "All statuses" || group.status === statusFilter;
        const query = searchQuery.trim().toLocaleLowerCase();
        const matchesSearch =
          !query ||
          `${group.name} ${group.type} ${group.description ?? ""} ${group.createdByMe ? "" : group.organizerName}`
            .toLocaleLowerCase()
            .includes(query);
        return matchesType && matchesStatus && matchesSearch;
      }),
    [tabGroups, typeFilter, statusFilter, searchQuery],
  );
  function selectNavigation(label: string) {
    setSidebarOpen(false);
    setNotice(`${label} is not available in this workspace preview yet.`);
  }

  async function copyInviteCode(inviteCode: string) {
    try {
      await navigator.clipboard.writeText(inviteCode);
      setNotice(`Invitation code ${inviteCode} copied.`);
    } catch {
      setNotice(`Copy this invitation code: ${inviteCode}`);
    }
  }

  async function copyInviteLink(inviteCode: string) {
    const inviteUrl = `${window.location.origin}/join?code=${encodeURIComponent(inviteCode)}`;
    try {
      await navigator.clipboard.writeText(inviteUrl);
      setNotice("Invitation link copied.");
    } catch {
      setNotice(`Share this invitation link: ${inviteUrl}`);
    }
  }

  const searchPlaceholder = tab === "joined" ? "Search joined groups by name or organizer" : "Search groups";

  function renderJoinedCard(group: SavingsGroup) {
    const details = joinedDetails[group.id];
    const data = details && details !== "error" ? details : null;
    const summary = data && user ? summarizeMembership(data, user.id) : null;
    const role = membershipRoles.get(group.id) === "organizer" ? "Co-organizer" : "Member";
    const balance = details === undefined
      ? <span className={`${styles.balancePill} ${styles.balanceNeutral}`}>Checking your balance…</span>
      : !summary
        ? <span className={`${styles.balancePill} ${styles.balanceNeutral}`}>Balance unavailable</span>
        : summary.outstanding > 0
          ? <span className={`${styles.balancePill} ${styles.balanceDue}`}><FiClock aria-hidden="true" />{money(summary.outstanding)} outstanding</span>
          : summary.hasDues
            ? <span className={`${styles.balancePill} ${styles.balancePaid}`}><FiCheckCircle aria-hidden="true" />Paid this cycle</span>
            : <span className={`${styles.balancePill} ${styles.balanceNeutral}`}>No dues yet</span>;
    const plan = data?.plan;
    return (
      <article className={`${styles.groupCard} ${styles.joinedCard}`} key={group.id}>
        <header className={styles.groupCardHeader}>
          <div className={styles.groupTitleRow}>
            <span className={styles.groupTypeIcon}>{groupTypeIcon(group.type)}</span>
            <div>
              <h2>{group.name}</h2>
              <p>Organized by {group.organizerName}</p>
            </div>
          </div>
          <span className={styles.joinedBadges}>
            <span className={styles.roleBadge}>{role}</span>
            <span className={styles.groupStatus}>{group.status}</span>
          </span>
        </header>
        <dl className={styles.joinedFacts}>
          <div><dt>Contribution plan</dt><dd>{plan ? `${money(koboToNaira(plan.amountKobo))} / ${frequencyLabels[plan.frequency]}` : details === undefined ? "…" : "Not set"}</dd></div>
          <div><dt>Your payout</dt><dd>{summary?.payout ? `#${summary.payout.payoutPosition} · ${formatDate(summary.payout.scheduledDate)}` : details === undefined ? "…" : "Not scheduled"}</dd></div>
        </dl>
        <div>{balance}</div>
        <footer className={styles.groupCardFooter}>
          <span>{group.type}</span>
          <Link href={`/groups/membership?groupId=${encodeURIComponent(group.id)}`}>My membership<FiArrowRight aria-hidden="true" /></Link>
        </footer>
      </article>
    );
  }

  function renderGroupNavigation() {
    return (
      <>
        {mainNavigation.map((item) => {
          const active = item.label === "My Groups";
          const content = (
            <>
              <span className={styles.navIcon}>{item.icon}</span>
              <span>{item.label}</span>
              {item.label === "Notifications" && unreadCount ? <span aria-label={`${unreadCount} unread`} className={styles.navBadge}>{badgeText(unreadCount)}</span> : null}
            </>
          );

          if (item.label === "Overview") {
            return (
              <Link
                className={styles.navItem}
                href="/dashboard"
                key={item.label}
                onClick={() => setSidebarOpen(false)}
              >
                {content}
              </Link>
            );
          }

          if (active) {
            return (
              <Link
                aria-current="page"
                className={`${styles.navItem} ${styles.navItemActive}`}
                href="/groups"
                key={item.label}
                onClick={() => setSidebarOpen(false)}
              >
                {content}
              </Link>
            );
          }

          if (item.label === "Contributions" || item.label === "Payouts" || item.label === "Transactions" || item.label === "Reports" || item.label === "Notifications") {
            return (
              <Link
                className={styles.navItem}
                href={item.label === "Contributions" ? "/contributions" : item.label === "Payouts" ? "/payouts" : item.label === "Transactions" ? "/transactions" : item.label === "Reports" ? "/reports" : "/notifications"}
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
              onClick={() => selectNavigation(item.label)}
              type="button"
            >
              {content}
            </button>
          );
        })}
      </>
    );
  }

  return (
    <div className={styles.workspace}>
      {sidebarOpen && (
        <button
          aria-label="Close navigation"
          className={styles.mobileScrim}
          onClick={() => setSidebarOpen(false)}
          type="button"
        />
      )}

      <aside className={`${styles.sidebar} ${sidebarOpen ? styles.sidebarOpen : ""}`}>
        <div className={styles.sidebarTop}>
          <Link className={styles.brand} href="/dashboard" onClick={() => setSidebarOpen(false)}>
            <span className={styles.brandMark}><FiLayers aria-hidden="true" /></span>
            <span className={styles.brandText}><strong>AjoFlow</strong><small>Organizer Overview</small></span>
          </Link>
          <button className={styles.closeSidebar} onClick={() => setSidebarOpen(false)} type="button" aria-label="Close navigation"><FiX aria-hidden="true" /></button>
          <nav className={styles.navigation} aria-label="Primary navigation">{renderGroupNavigation()}</nav>
          <div className={styles.navDivider} />
          <nav className={styles.navigation} aria-label="Account navigation">
            {accountNavigation.map((item) => item.label === "Subscription" || item.label === "Settings" ? (
              <Link className={styles.navItem} href={item.label === "Subscription" ? "/subscription" : "/settings"} key={item.label} onClick={() => setSidebarOpen(false)}>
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
            <div className={styles.planIcon}><FiShield aria-hidden="true" /></div>
            <div><strong>{planLabel.name}</strong><small>{planLabel.detail}</small></div>
            <Link href="/subscription" onClick={() => setSidebarOpen(false)}>Manage plan <FiArrowUpRight aria-hidden="true" /></Link>
          </div>
          <div className={styles.profileRow}>
            <span className={styles.avatar}>{initials}</span>
            <span><strong>{user?.fullName}</strong><small>{user?.email ?? user?.phone}</small></span>
            <button type="button" onClick={() => void signOut()} aria-label="Sign out"><FiLogOut aria-hidden="true" /></button>
          </div>
        </div>
      </aside>

      <div className={styles.mainColumn}>
        <header className={styles.topBar}>
          <div className={styles.topBarStart}>
            <button className={styles.menuButton} onClick={() => setSidebarOpen(true)} type="button" aria-label="Open navigation"><FiMenu aria-hidden="true" /></button>
            <nav className={styles.breadcrumb} aria-label="Breadcrumb"><Link href="/dashboard">Workspace</Link><span>/</span><span>My Groups</span></nav>
          </div>
          <div className={styles.topBarEnd}>
            {!showWelcomeEmptyState && <label className={styles.searchBox}><FiSearch aria-hidden="true" /><input aria-label={searchPlaceholder} onChange={(event) => setSearchQuery(event.currentTarget.value)} placeholder={searchPlaceholder} value={searchQuery} /></label>}
            <Link className={styles.notificationButton} href="/notifications" aria-label={unreadCount ? `Notifications, ${unreadCount} unread` : "Notifications"}><FiBell aria-hidden="true" />{unreadCount ? <span>{badgeText(unreadCount)}</span> : null}</Link>
            <span aria-label={user?.fullName} className={styles.topAvatar}>{initials}</span>
          </div>
        </header>

        <main className={`${styles.mainContent} ${showWelcomeEmptyState ? styles.emptyPageMain : ""}`}>
          {notice && <div className={styles.notice} role="status" aria-live="polite"><span>{notice}</span><button type="button" onClick={() => setNotice("")} aria-label="Dismiss message"><FiX aria-hidden="true" /></button></div>}

          {isLoading ? (
            <section className={styles.emptyState} aria-live="polite">
              <span><FiLayers aria-hidden="true" /></span>
              <h2>Loading your groups</h2>
              <p>Your groups are being retrieved from AjoFlow.</p>
            </section>
          ) : loadError ? (
            <section className={styles.emptyState} role="alert">
              <span><FiInfo aria-hidden="true" /></span>
              <h2>We couldn’t load your groups</h2>
              <p>{loadError}</p>
              <button className={styles.createButton} onClick={() => void loadGroups()} type="button">Try again</button>
            </section>
          ) : showWelcomeEmptyState ? (
            <EmptyStateStage><section className={styles.emptyJourneyCard} aria-labelledby="empty-groups-title">
              <span className={styles.emptyJourneyIcon}><FiLayers aria-hidden="true" /><i><FiPlus aria-hidden="true" /></i></span>
              <div className={styles.emptyJourneyCopy}>
                <h1 id="empty-groups-title">Your Ajo journey starts here</h1>
                <p>You don’t belong to any savings groups yet. {canCreateGroups ? "Start a contribution circle or join an existing group using an invitation code." : "Join an existing group using an invitation code."}</p>
              </div>
              <div className={styles.emptyJourneyActions}>
                {canCreateGroups && <Link className={styles.createButton} href="/groups/new"><FiPlus aria-hidden="true" /><span>Create a Group</span></Link>}
                <Link className={styles.emptyJoinButton} href="/join"><FiKey aria-hidden="true" /><span>Join a Group</span></Link>
              </div>
              {canCreateGroups && <p className={styles.emptyJourneyHelp}>Need help getting started? <Link href="/onboarding">Read our quick organizer guide</Link>.</p>}
            </section></EmptyStateStage>
          ) : (
          <>
          <section className={styles.pageHeading}>
            <div>
              <h1>My Groups</h1>
              <p>Manage the circles you run and the ones you’ve joined.</p>
            </div>
            {canCreateGroups && <Link className={styles.createButton} href="/groups/new"><FiPlus aria-hidden="true" /><span>Create group</span></Link>}
          </section>

          <div className={styles.groupTabs} role="tablist" aria-label="Group lists">
            {([["organizing", "Organizing", organizingGroups.length], ["joined", "Joined", joinedGroups.length]] as const).map(([id, label, count]) => (
              <button
                aria-controls="groups-tab-panel"
                aria-selected={tab === id}
                className={tab === id ? styles.groupTabActive : ""}
                id={`groups-tab-${id}`}
                key={id}
                onClick={() => selectTab(id)}
                onKeyDown={(event) => {
                  if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
                  const next = id === "organizing" ? "joined" : "organizing";
                  selectTab(next);
                  document.getElementById(`groups-tab-${next}`)?.focus();
                }}
                role="tab"
                tabIndex={tab === id ? 0 : -1}
                type="button"
              >
                <span>{label}</span>
                <span className={styles.groupTabCount}>{count}</span>
              </button>
            ))}
          </div>

          <div className={styles.groupTabPanel} id="groups-tab-panel" role="tabpanel" aria-labelledby={`groups-tab-${tab}`}>
          {tabGroups.length === 0 ? (
            tab === "organizing" ? (
              <section className={styles.tabEmptyCard} aria-labelledby="organizing-empty-title">
                <span className={styles.tabEmptyIcon}><FiLayers aria-hidden="true" /></span>
                <div>
                  <h2 id="organizing-empty-title">You haven’t created a group yet</h2>
                  <p>{canCreateGroups ? "Start an Ajo, Esusu or cooperative circle and invite members with a code." : "Your workspace role can view groups but not create them. Ask a workspace owner or admin to start one."}</p>
                </div>
                {canCreateGroups && <Link className={styles.createButton} href="/groups/new"><FiPlus aria-hidden="true" /><span>Create group</span></Link>}
              </section>
            ) : (
              <section className={styles.tabEmptyCard} aria-labelledby="joined-empty-title">
                <span className={styles.tabEmptyIcon}><FiUsers aria-hidden="true" /></span>
                <div>
                  <h2 id="joined-empty-title">You haven’t joined a group yet</h2>
                  <p>Ask an organizer for an invitation code to join their circle.</p>
                </div>
                <div className={styles.tabEmptyActions}>
                  <Link className={styles.createButton} href="/join"><FiUserPlus aria-hidden="true" /><span>Join a group</span></Link>
                  <Link className={styles.tabEmptyLink} href="/join">Enter invitation code</Link>
                </div>
              </section>
            )
          ) : (
          <>
          <section className={styles.filters} aria-label="Group filters">
            <label className={`${styles.searchBox} ${styles.mobileSearchBox}`}><FiSearch aria-hidden="true" /><input aria-label={searchPlaceholder} onChange={(event) => setSearchQuery(event.currentTarget.value)} placeholder={searchPlaceholder} value={searchQuery} /></label>
            <div className={styles.filterGroup}>
              <span className={styles.filterLabel}>Type</span>
              <div className={styles.filterOptions}>
                {(["All types", ...groupTypeOptions] as Array<GroupType | "All types">).map((filter) => (
                  <button className={typeFilter === filter ? styles.filterSelected : ""} key={filter} onClick={() => setTypeFilter(filter)} type="button" aria-pressed={typeFilter === filter}>{filter}</button>
                ))}
              </div>
            </div>
            <div className={styles.filterGroup}>
              <span className={styles.filterLabel}>Status</span>
              <div className={styles.filterOptions}>
                {statusOptions.map((filter) => (
                  <button className={statusFilter === filter ? styles.filterSelected : ""} key={filter} onClick={() => setStatusFilter(filter)} type="button" aria-pressed={statusFilter === filter}>{filter}</button>
                ))}
              </div>
            </div>
          </section>

          {filteredGroups.length > 0 ? (
            tab === "joined" ? (
              <section className={`${styles.groupGrid} ${styles.joinedGrid}`} aria-label="Groups you joined as a member">
                {filteredGroups.map(renderJoinedCard)}
              </section>
            ) : (
            <section className={styles.groupGrid} aria-label="Groups you organize">
              {filteredGroups.map((group) => {
                return (
                  <article className={styles.groupCard} key={group.id}>
                    <header className={styles.groupCardHeader}>
                      <div className={styles.groupTitleRow}>
                        <span className={styles.groupTypeIcon}>{groupTypeIcon(group.type)}</span>
                        <div>
                          <h2>{group.name}</h2>
                          <p>{group.type}</p>
                          {group.description && <small className={styles.groupDescription}>{group.description}</small>}
                        </div>
                      </div>
                      <span className={styles.groupStatus}>{group.status}</span>
                    </header>
                    <div className={styles.inviteCodeRow}><span>Invitation code <strong>{group.inviteCode}</strong></span><div><button onClick={() => void copyInviteCode(group.inviteCode)} type="button"><FiCopy aria-hidden="true" />Copy code</button><button onClick={() => void copyInviteLink(group.inviteCode)} type="button"><FiShare2 aria-hidden="true" />Copy link</button></div></div>
                    <div className={styles.groupCardFooter}>
                      <span><FiCalendar aria-hidden="true" />Starts: <strong>{formatGroupDate(group.startDate)}</strong></span>
                      <span>Created {formatGroupDate(group.createdAt)}</span>
                      <span className={styles.cardLinks}>
                        <Link href={`/members/directory?groupId=${encodeURIComponent(group.id)}`}><FiUsers aria-hidden="true" />View members</Link>
                        <Link href={`/groups/manage?groupId=${encodeURIComponent(group.id)}`}><FiSettings aria-hidden="true" />Manage</Link>
                      </span>
                    </div>
                  </article>
                );
              })}
            </section>
            )
          ) : (
            <section className={styles.emptyState}>
              <span><FiLayers aria-hidden="true" /></span>
              <h2>No groups match these filters</h2>
              <p>Try another group type or status.</p>
            </section>
          )}
          </>
          )}
          </div>
          </>
          )}
        </main>
      </div>

    </div>
  );
}

export default MyGroups;
