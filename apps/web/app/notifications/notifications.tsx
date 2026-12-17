"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import {
  FiCalendar,
  FiCheck,
  FiCheckCircle,
  FiDollarSign,
  FiBell,
  FiInfo,
  FiSearch,
  FiSettings,
  FiUserPlus,
  FiUsers,
  FiX,
} from "react-icons/fi";
import WorkspaceShell from "../workspace-shell";
import EmptyState from "../empty-state";
import styles from "./notifications.module.css";

type NotificationCategory = "Contributions" | "Payouts" | "Members" | "System";
type NotificationItem = {
  id: string;
  category: NotificationCategory;
  title: string;
  message: string;
  time: string;
  unread: boolean;
};
type CategoryFilter = "All" | NotificationCategory;

const initialNotifications: NotificationItem[] = [
  {
    id: "contribution-chinedu",
    category: "Contributions",
    title: "Contribution confirmed for Chinedu Okafor",
    message: "₦50,000 bank transfer recorded for December Ajo. Receipt #AJF-9042 was generated.",
    time: "18 minutes ago",
    unread: true,
  },
  {
    id: "payout-fatima",
    category: "Payouts",
    title: "Upcoming payout scheduled for Dec 15",
    message: "Fatima Bello (Position #3) is scheduled to receive ₦300,000 from December Ajo on Dec 15.",
    time: "2 hours ago",
    unread: true,
  },
  {
    id: "overdue-blessing",
    category: "Contributions",
    title: "Overdue contribution alert",
    message: "Blessing Eze’s ₦30,000 contribution for Family Monthly Contribution is 7 days past due.",
    time: "Yesterday at 16:20",
    unread: true,
  },
  {
    id: "member-aisha",
    category: "Members",
    title: "New member accepted invitation",
    message: "Aisha Ibrahim joined Wuse Market Thrift and viewed her contribution schedule.",
    time: "Dec 07, 2026",
    unread: false,
  },
  {
    id: "cycle-opened",
    category: "System",
    title: "December Ajo cycle is open",
    message: "The December contribution cycle is ready for member payments and confirmations.",
    time: "Dec 01, 2026",
    unread: true,
  },
  {
    id: "weekly-summary",
    category: "System",
    title: "Your weekly activity summary is ready",
    message: "Review this week’s collections, pending balances, and upcoming payouts in Reports.",
    time: "Nov 30, 2026",
    unread: false,
  },
];

const categories: CategoryFilter[] = ["All", "Contributions", "Payouts", "Members", "System"];
const categoryStyles: Record<NotificationCategory, string | undefined> = {
  Contributions: styles.iconContributions,
  Payouts: styles.iconPayouts,
  Members: styles.iconMembers,
  System: styles.iconSystem,
};

function CategoryIcon({ category }: { category: NotificationCategory }) {
  if (category === "Contributions") return <FiDollarSign aria-hidden="true" />;
  if (category === "Payouts") return <FiCalendar aria-hidden="true" />;
  if (category === "Members") return <FiUserPlus aria-hidden="true" />;
  return <FiSettings aria-hidden="true" />;
}

function Notifications({ initialEmpty = false }: { initialEmpty?: boolean }) {
  const [notifications, setNotifications] = useState<NotificationItem[]>(initialEmpty ? [] : initialNotifications);
  const [categoryFilter, setCategoryFilter] = useState<CategoryFilter>("All");
  const [searchQuery, setSearchQuery] = useState("");
  const [notice, setNotice] = useState("");
  const unreadCount = notifications.filter((item) => item.unread).length;

  const filteredNotifications = useMemo(() => {
    const query = searchQuery.trim().toLocaleLowerCase();
    return notifications.filter((item) => {
      const matchesCategory = categoryFilter === "All" || item.category === categoryFilter;
      const matchesSearch = !query || `${item.title} ${item.message} ${item.category}`.toLocaleLowerCase().includes(query);
      return matchesCategory && matchesSearch;
    });
  }, [notifications, categoryFilter, searchQuery]);

  function markAllRead() {
    if (unreadCount === 0) return;
    setNotifications((current) => current.map((item) => ({ ...item, unread: false })));
    setNotice(`${unreadCount} notifications marked as read in this preview.`);
  }

  function markOneRead(notification: NotificationItem) {
    if (!notification.unread) return;
    setNotifications((current) => current.map((item) => item.id === notification.id ? { ...item, unread: false } : item));
    setNotice(`Marked “${notification.title}” as read in this preview.`);
  }

  return (
    <WorkspaceShell activeSection="Notifications" notificationCount={unreadCount} onSearchChange={setSearchQuery} searchPlaceholder="Search notifications..." searchValue={searchQuery}>
      {notice && <div className={styles.notice} role="status"><span>{notice}</span><button aria-label="Dismiss message" onClick={() => setNotice("")} type="button"><FiX aria-hidden="true" /></button></div>}

      {notifications.length > 0 && <section className={styles.pageHeading}>
        <div><span className={styles.previewTag}>Sample workspace</span><h1>Notifications</h1><p>Stay updated on contributions, payout schedules, and member activity.</p></div>
        {notifications.length > 0 && <button className={styles.markAllButton} disabled={unreadCount === 0} onClick={markAllRead} type="button">{unreadCount > 0 ? "Mark all as read" : "All caught up"}</button>}
      </section>}

      {notifications.length === 0 ? <EmptyState
        icon={<FiBell aria-hidden="true" />}
        title="You’re all caught up"
        description="When a contribution is recorded, a payout is scheduled, or a member joins, updates will appear here."
        primaryAction={<Link className={styles.emptyAction} href="/dashboard">Back to overview</Link>}
      /> : <>
      <section className={styles.inboxControls} aria-label="Notification categories and search">
        <div className={styles.categoryTabs} role="group" aria-label="Filter notifications">
          {categories.map((category) => <button aria-pressed={categoryFilter === category} className={categoryFilter === category ? styles.tabActive : ""} key={category} onClick={() => setCategoryFilter(category)} type="button">{category === "All" ? `All (${notifications.length})` : category}</button>)}
        </div>
        <label className={styles.inlineSearch}><FiSearch aria-hidden="true" /><input aria-label="Search notifications" onChange={(event) => setSearchQuery(event.currentTarget.value)} placeholder="Search notifications" value={searchQuery} /></label>
      </section>

      <section className={styles.inbox} aria-label="Notifications" aria-live="polite">
        {filteredNotifications.map((notification) => (
          <article className={`${styles.notificationItem} ${notification.unread ? styles.unreadItem : ""}`} key={notification.id}>
            <span className={`${styles.notificationIcon} ${categoryStyles[notification.category] ?? ""}`}><CategoryIcon category={notification.category} /></span>
            <div className={styles.notificationContent}>
              <div className={styles.notificationTitleRow}><h2>{notification.title}</h2>{notification.unread && <span aria-label="Unread" className={styles.unreadDot} />}</div>
              <p>{notification.message}</p>
              <div className={styles.notificationMeta}><span className={styles.categoryLabel}>{notification.category}</span><time>{notification.time}</time></div>
            </div>
            {notification.unread ? <button aria-label={`Mark ${notification.title} as read`} className={styles.markReadButton} onClick={() => markOneRead(notification)} type="button"><FiCheck aria-hidden="true" /><span>Mark read</span></button> : <span className={styles.readLabel}><FiCheckCircle aria-hidden="true" />Read</span>}
          </article>
        ))}
        {!filteredNotifications.length && <div className={styles.emptyState}><span><FiUsers aria-hidden="true" /></span><h2>No notifications found</h2><p>Try another category or search term.</p></div>}
      </section>
      </>}

      {notifications.length > 0 && <p className={styles.previewNote}><FiInfo aria-hidden="true" />Notification read status is stored in this page preview only.</p>}
    </WorkspaceShell>
  );
}

export default Notifications;
