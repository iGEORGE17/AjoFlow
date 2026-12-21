"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  FiActivity,
  FiArrowUpRight,
  FiBarChart2,
  FiBell,
  FiCalendar,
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
  FiUsers,
  FiX,
} from "react-icons/fi";
import styles from "./groups.module.css";
import { getUserInitials, useAuth } from "../auth-provider";
import { EmptyStateStage } from "../empty-state";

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
};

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
  const response = await fetch(`/api/v1/${path}`, {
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
  { label: "Members", icon: <FiUsers aria-hidden="true" /> },
  { label: "Contributions", icon: <FiDollarSign aria-hidden="true" /> },
  { label: "Payouts", icon: <FiCreditCard aria-hidden="true" /> },
  { label: "Transactions", icon: <FiActivity aria-hidden="true" /> },
  { label: "Reports", icon: <FiBarChart2 aria-hidden="true" /> },
  { label: "Notifications", icon: <FiBell aria-hidden="true" />, badge: "4" },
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
  const [groups, setGroups] = useState<SavingsGroup[]>([]);
  const [businesses, setBusinesses] = useState<BusinessAccess[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [typeFilter, setTypeFilter] = useState<GroupType | "All types">("All types");
  const [statusFilter, setStatusFilter] = useState<GroupStatus | "All statuses">("All statuses");
  const [searchQuery, setSearchQuery] = useState("");
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [notice, setNotice] = useState("");
  const initials = getUserInitials(user?.fullName ?? "");
  const creatableBusiness = businesses.find((business) =>
    ["owner", "admin", "staff"].includes(business.membershipRole),
  );
  const canCreateGroups = Boolean(creatableBusiness);
  const showWelcomeEmptyState = !isLoading && !loadError && groups.length === 0;

  const loadGroups = useCallback(async () => {
    setIsLoading(true);
    setLoadError("");
    try {
      const apiGroups = await requestApi<ApiGroup[]>("groups");
      setGroups(
        apiGroups.map((group) => ({
          id: group.id,
          name: group.name,
          description: group.description ?? undefined,
          type: groupTypeLabels[group.groupType],
          status: groupStatusLabels[group.status],
          startDate: group.startDate,
          endDate: group.endDate,
          createdAt: group.createdAt,
          inviteCode: group.inviteCode,
        })),
      );
      try {
        setBusinesses(await requestApi<BusinessAccess[]>("businesses"));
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

  async function signOut() {
    try {
      await logout();
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Unable to sign out.");
    }
  }

  const filteredGroups = useMemo(
    () =>
      groups.filter((group) => {
        const matchesType = typeFilter === "All types" || group.type === typeFilter;
        const matchesStatus = statusFilter === "All statuses" || group.status === statusFilter;
        const query = searchQuery.trim().toLocaleLowerCase();
        const matchesSearch =
          !query ||
          `${group.name} ${group.type} ${group.description ?? ""}`
            .toLocaleLowerCase()
            .includes(query);
        return matchesType && matchesStatus && matchesSearch;
      }),
    [groups, typeFilter, statusFilter, searchQuery],
  );
  function selectNavigation(label: string) {
    setSidebarOpen(false);
    if (label === "Notifications") {
      setNotice("You have 4 unread notifications in this preview.");
      return;
    }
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

  function renderGroupNavigation() {
    return (
      <>
        {mainNavigation.map((item) => {
          const active = item.label === "My Groups";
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
            <div><strong>Professional Plan</strong><small>Workspace plan</small></div>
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
            {!showWelcomeEmptyState && <label className={styles.searchBox}><FiSearch aria-hidden="true" /><input aria-label="Search groups" onChange={(event) => setSearchQuery(event.currentTarget.value)} placeholder="Search groups" value={searchQuery} /></label>}
            <Link className={styles.notificationButton} href="/notifications" aria-label="Notifications, 4 unread"><FiBell aria-hidden="true" /><span>4</span></Link>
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
              <p>Manage your Ajo, Esusu, and cooperative thrift circles.</p>
            </div>
            {canCreateGroups && <Link className={styles.createButton} href="/groups/new"><FiPlus aria-hidden="true" /><span>Create group</span></Link>}
          </section>

          <section className={styles.filters} aria-label="Group filters">
            <label className={`${styles.searchBox} ${styles.mobileSearchBox}`}><FiSearch aria-hidden="true" /><input aria-label="Search groups" onChange={(event) => setSearchQuery(event.currentTarget.value)} placeholder="Search groups" value={searchQuery} /></label>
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
            <section className={styles.groupGrid} aria-label="Savings groups">
              {filteredGroups.map((group) => {
                const typeIcon = group.type === "Fixed Savings"
                  ? <FiShoppingBag aria-hidden="true" />
                  : group.type === "Cooperative Contribution"
                    ? <FiUsers aria-hidden="true" />
                    : <FiRepeat aria-hidden="true" />;
                return (
                  <article className={styles.groupCard} key={group.id}>
                    <header className={styles.groupCardHeader}>
                      <div className={styles.groupTitleRow}>
                        <span className={styles.groupTypeIcon}>{typeIcon}</span>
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
                      <Link href={`/members/directory?groupId=${encodeURIComponent(group.id)}`}><FiUsers aria-hidden="true" />View members</Link>
                    </div>
                  </article>
                );
              })}
            </section>
          ) : (
            <section className={styles.emptyState}>
              <span><FiLayers aria-hidden="true" /></span>
              <h2>No groups match these filters</h2>
              <p>Try another group type or status.</p>
              {canCreateGroups && <Link className={styles.createButton} href="/groups/new"><FiPlus aria-hidden="true" />Create group</Link>}
            </section>
          )}
          </>
          )}
        </main>
      </div>

    </div>
  );
}

export default MyGroups;
