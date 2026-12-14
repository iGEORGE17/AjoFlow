"use client";

import { useState, type ReactNode } from "react";
import Link from "next/link";
import {
  FiActivity,
  FiArrowUpRight,
  FiBarChart2,
  FiBell,
  FiCreditCard,
  FiDollarSign,
  FiGrid,
  FiHelpCircle,
  FiLayers,
  FiLogOut,
  FiMenu,
  FiMoreHorizontal,
  FiSearch,
  FiSettings,
  FiShield,
  FiUsers,
  FiX,
} from "react-icons/fi";
import styles from "./workspace-shell.module.css";
import { getUserInitials, useAuth } from "./auth-provider";

type WorkspaceSection = "Overview" | "My Groups" | "Members" | "Contributions" | "Payouts" | "Transactions" | "Reports" | "Notifications" | "Subscription" | "Settings" | "Help & support";

const mainNavigation = [
  { label: "Overview", icon: <FiGrid aria-hidden="true" />, href: "/dashboard" },
  { label: "My Groups", icon: <FiLayers aria-hidden="true" />, href: "/groups" },
  { label: "Members", icon: <FiUsers aria-hidden="true" />, href: "/members" },
  { label: "Contributions", icon: <FiDollarSign aria-hidden="true" />, href: "/contributions" },
  { label: "Payouts", icon: <FiCreditCard aria-hidden="true" />, href: "/payouts" },
  { label: "Transactions", icon: <FiActivity aria-hidden="true" />, href: "/transactions" },
  { label: "Reports", icon: <FiBarChart2 aria-hidden="true" />, href: "/reports" },
  { label: "Notifications", icon: <FiBell aria-hidden="true" />, href: "/notifications" },
];

const accountNavigation = [
  { label: "Subscription", icon: <FiCreditCard aria-hidden="true" />, href: "/subscription" },
  { label: "Settings", icon: <FiSettings aria-hidden="true" />, href: "/settings" },
  { label: "Help & support", icon: <FiHelpCircle aria-hidden="true" />, href: "/help" },
];

type WorkspaceShellProps = {
  activeSection: WorkspaceSection;
  children: ReactNode;
  headerAction?: ReactNode;
  searchValue?: string;
  onSearchChange?: (value: string) => void;
  searchPlaceholder?: string;
  notificationCount?: number;
};

export default function WorkspaceShell({
  activeSection,
  children,
  headerAction,
  searchValue,
  onSearchChange,
  searchPlaceholder = "Search members, groups...",
  notificationCount = 4,
}: WorkspaceShellProps) {
  const { user, logout } = useAuth();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [notice, setNotice] = useState("");
  const initials = getUserInitials(user?.fullName ?? "");

  async function signOut() {
    try {
      await logout();
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Unable to sign out.");
    }
  }

  function chooseUnavailableSection(label: string) {
    setSidebarOpen(false);
    setNotice(label === "Notifications" ? "You have 4 unread notifications in this preview." : `${label} is not available in this workspace preview yet.`);
  }

  function renderNavigation() {
    return mainNavigation.map((item) => {
      const active = item.label === activeSection;
      const content = (
        <>
          <span className={styles.navIcon}>{item.icon}</span>
          <span>{item.label}</span>
          {item.label === "Notifications" && notificationCount > 0 && <span className={styles.navBadge}>{notificationCount}</span>}
        </>
      );

      if ("href" in item) {
        return (
          <Link
            aria-current={active ? "page" : undefined}
            className={`${styles.navItem} ${active ? styles.navItemActive : ""}`}
            href={item.href}
            key={item.label}
            onClick={() => setSidebarOpen(false)}
          >
            {content}
          </Link>
        );
      }

      return (
        <button className={styles.navItem} key={item.label} onClick={() => chooseUnavailableSection(item.label)} type="button">
          {content}
        </button>
      );
    });
  }

  return (
    <div className={styles.workspace}>
      {sidebarOpen && <button aria-label="Close navigation" className={styles.mobileScrim} onClick={() => setSidebarOpen(false)} type="button" />}

      <aside className={`${styles.sidebar} ${sidebarOpen ? styles.sidebarOpen : ""}`}>
        <div className={styles.sidebarTop}>
          <Link className={styles.brand} href="/dashboard" onClick={() => setSidebarOpen(false)}>
            <span className={styles.brandMark}><FiLayers aria-hidden="true" /></span>
            <span className={styles.brandText}><strong>AjoFlow</strong><small>Organizer</small></span>
          </Link>
          <button aria-label="Close navigation" className={styles.closeSidebar} onClick={() => setSidebarOpen(false)} type="button"><FiX aria-hidden="true" /></button>
          <nav aria-label="Primary navigation" className={styles.navigation}>{renderNavigation()}</nav>
          <div className={styles.navDivider} />
          <nav aria-label="Account navigation" className={styles.navigation}>
            {accountNavigation.map((item) => {
              const content = <><span className={styles.navIcon}>{item.icon}</span><span>{item.label}</span></>;
              if ("href" in item) return <Link aria-current={item.label === activeSection ? "page" : undefined} className={`${styles.navItem} ${item.label === activeSection ? styles.navItemActive : ""}`} href={item.href} key={item.label} onClick={() => setSidebarOpen(false)}>{content}</Link>;
              return <button className={styles.navItem} key={item.label} onClick={() => chooseUnavailableSection(item.label)} type="button">{content}</button>;
            })}
          </nav>
        </div>

        <div className={styles.sidebarBottom}>
          <div className={styles.planCard}>
            <span className={styles.planIcon}><FiShield aria-hidden="true" /></span>
            <span className={styles.planName}><strong>Professional Plan</strong><small>Workspace plan</small></span>
            <Link href="/subscription" onClick={() => setSidebarOpen(false)}>Manage plan <FiArrowUpRight aria-hidden="true" /></Link>
          </div>
          <div className={styles.profileRow}>
            <span className={styles.avatar}>{initials}</span>
            <span className={styles.profileInfo}><strong>{user?.fullName}</strong><small>{user?.email ?? user?.phone}</small></span>
            <button aria-label="Sign out" type="button" onClick={() => void signOut()}><FiLogOut aria-hidden="true" /></button>
          </div>
        </div>
      </aside>

      <div className={styles.mainColumn}>
        <header className={styles.topBar}>
          <div className={styles.topBarStart}>
            <button aria-label="Open navigation" className={styles.menuButton} onClick={() => setSidebarOpen(true)} type="button"><FiMenu aria-hidden="true" /></button>
            <nav aria-label="Breadcrumb" className={styles.breadcrumb}><Link href="/dashboard">Workspace</Link><span>/</span><span>{activeSection}</span></nav>
          </div>
          <div className={styles.topBarEnd}>
            {onSearchChange && (
              <label className={styles.headerSearch}>
                <FiSearch aria-hidden="true" />
                <input aria-label={searchPlaceholder} onChange={(event) => onSearchChange(event.currentTarget.value)} placeholder={searchPlaceholder} type="search" value={searchValue ?? ""} />
              </label>
            )}
            {headerAction}
            <Link aria-label={`Notifications, ${notificationCount} unread`} className={styles.notificationButton} href="/notifications"><FiBell aria-hidden="true" />{notificationCount > 0 && <span>{notificationCount}</span>}</Link>
            <span aria-label={user?.fullName} className={styles.topAvatar}>{initials}</span>
          </div>
        </header>

        <main className={styles.mainContent}>
          {notice && <div className={styles.shellNotice} role="status"><span>{notice}</span><button aria-label="Dismiss message" onClick={() => setNotice("")} type="button"><FiX aria-hidden="true" /></button></div>}
          {children}
        </main>
      </div>
    </div>
  );
}
