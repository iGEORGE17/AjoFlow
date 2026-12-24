"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  FiAlertCircle,
  FiBell,
  FiCalendar,
  FiCheck,
  FiCheckCircle,
  FiDollarSign,
  FiLifeBuoy,
  FiRefreshCw,
  FiSearch,
  FiUserPlus,
  FiUsers,
  FiX,
} from "react-icons/fi";
import WorkspaceShell from "../workspace-shell";
import EmptyState from "../empty-state";
import {
  formatNotificationTime,
  loadNotifications,
  markAllNotificationsRead,
  markNotificationsRead,
  reloadUnreadCount,
  type NotificationCategory,
  type NotificationItem,
} from "../../lib/notifications";
import styles from "./notifications.module.css";

type CategoryFilter = "All" | NotificationCategory;
type LoadState = "loading" | "ready" | "error";

const categories: CategoryFilter[] = ["All", "Contributions", "Payouts", "Members", "Support"];
const categoryStyles: Record<NotificationCategory, string | undefined> = {
  Contributions: styles.iconContributions,
  Payouts: styles.iconPayouts,
  Members: styles.iconMembers,
  Support: styles.iconSystem,
};

function CategoryIcon({ category }: { category: NotificationCategory }) {
  if (category === "Contributions") return <FiDollarSign aria-hidden="true" />;
  if (category === "Payouts") return <FiCalendar aria-hidden="true" />;
  if (category === "Support") return <FiLifeBuoy aria-hidden="true" />;
  return <FiUserPlus aria-hidden="true" />;
}

function Notifications({ initialEmpty = false }: { initialEmpty?: boolean }) {
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [loadState, setLoadState] = useState<LoadState>(initialEmpty ? "ready" : "loading");
  const [loadError, setLoadError] = useState("");
  const [now, setNow] = useState(() => new Date());
  const [categoryFilter, setCategoryFilter] = useState<CategoryFilter>("All");
  const [searchQuery, setSearchQuery] = useState("");
  const [notice, setNotice] = useState("");
  const unreadCount = notifications.filter((item) => item.unread).length;

  const load = useCallback(async () => {
    setLoadState("loading");
    try {
      const feed = await loadNotifications();
      setNotifications(feed.items);
      setNow(new Date());
      setLoadState("ready");
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : "Notifications are unavailable right now.");
      setLoadState("error");
    }
  }, []);

  useEffect(() => {
    if (initialEmpty) return;
    // Loading on mount; the state updates happen after the request resolves.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [initialEmpty, load]);

  const filteredNotifications = useMemo(() => {
    const query = searchQuery.trim().toLocaleLowerCase();
    return notifications.filter((item) => {
      const matchesCategory = categoryFilter === "All" || item.category === categoryFilter;
      const matchesSearch = !query || `${item.title} ${item.message} ${item.category}`.toLocaleLowerCase().includes(query);
      return matchesCategory && matchesSearch;
    });
  }, [notifications, categoryFilter, searchQuery]);

  async function markAllRead() {
    if (unreadCount === 0) return;
    const previous = notifications;
    setNotifications((current) => current.map((item) => ({ ...item, unread: false })));
    try {
      await markAllNotificationsRead();
      setNotice(`${unreadCount} notification${unreadCount === 1 ? "" : "s"} marked as read.`);
    } catch (error) {
      setNotifications(previous);
      reloadUnreadCount();
      setNotice(error instanceof Error ? error.message : "Couldn’t mark notifications as read.");
    }
  }

  async function markOneRead(notification: NotificationItem, announce = true) {
    if (!notification.unread) return;
    setNotifications((current) => current.map((item) => item.key === notification.key ? { ...item, unread: false } : item));
    try {
      await markNotificationsRead([notification.key]);
      if (announce) setNotice(`Marked “${notification.title}” as read.`);
    } catch (error) {
      setNotifications((current) => current.map((item) => item.key === notification.key ? { ...item, unread: true } : item));
      reloadUnreadCount();
      if (announce) setNotice(error instanceof Error ? error.message : "Couldn’t mark the notification as read.");
    }
  }

  const showInbox = loadState === "ready" && notifications.length > 0;

  return (
    <WorkspaceShell activeSection="Notifications" onSearchChange={setSearchQuery} searchPlaceholder="Search notifications..." searchValue={searchQuery}>
      {notice && <div className={styles.notice} role="status"><span>{notice}</span><button aria-label="Dismiss message" onClick={() => setNotice("")} type="button"><FiX aria-hidden="true" /></button></div>}

      {loadState !== "ready" || notifications.length > 0 ? <section className={styles.pageHeading}>
        <div><h1>Notifications</h1><p>Payments, payout dates, overdue dues and new members across your circles.</p></div>
        {showInbox && <button className={styles.markAllButton} disabled={unreadCount === 0} onClick={() => void markAllRead()} type="button">{unreadCount > 0 ? "Mark all as read" : "All caught up"}</button>}
      </section> : null}

      {loadState === "loading" && <section aria-busy="true" aria-label="Loading notifications" className={styles.inbox}>
        {[0, 1, 2, 3].map((row) => <div className={styles.skeletonRow} key={row}><span /><div><span /><span /></div></div>)}
      </section>}

      {loadState === "error" && <section className={styles.inbox} role="alert">
        <div className={styles.emptyState}>
          <span><FiAlertCircle aria-hidden="true" /></span>
          <h2>Couldn’t load notifications</h2>
          <p>{loadError}</p>
          <button className={styles.retryButton} onClick={() => void load()} type="button"><FiRefreshCw aria-hidden="true" />Try again</button>
        </div>
      </section>}

      {loadState === "ready" && notifications.length === 0 && <EmptyState
        icon={<FiBell aria-hidden="true" />}
        title="You’re all caught up"
        description="When a payment is recorded, a payout comes up, a due is missed, or a member joins one of your circles, it will appear here."
        primaryAction={<Link className={styles.emptyAction} href="/dashboard">Back to overview</Link>}
      />}

      {showInbox && <>
      <section className={styles.inboxControls} aria-label="Notification categories and search">
        <div className={styles.categoryTabs} role="group" aria-label="Filter notifications">
          {categories.map((category) => <button aria-pressed={categoryFilter === category} className={categoryFilter === category ? styles.tabActive : ""} key={category} onClick={() => setCategoryFilter(category)} type="button">{category === "All" ? `All (${notifications.length})` : category}</button>)}
        </div>
        <label className={styles.inlineSearch}><FiSearch aria-hidden="true" /><input aria-label="Search notifications" onChange={(event) => setSearchQuery(event.currentTarget.value)} placeholder="Search notifications" value={searchQuery} /></label>
      </section>

      <section className={styles.inbox} aria-label="Notifications">
        {filteredNotifications.map((notification) => (
          <article className={`${styles.notificationItem} ${notification.unread ? styles.unreadItem : ""}`} key={notification.key}>
            <span className={`${styles.notificationIcon} ${categoryStyles[notification.category] ?? ""}`}><CategoryIcon category={notification.category} /></span>
            <div className={styles.notificationContent}>
              <div className={styles.notificationTitleRow}>
                <h2>{notification.href ? <Link className={styles.titleLink} href={notification.href} onClick={() => void markOneRead(notification, false)}>{notification.title}</Link> : notification.title}</h2>
                {notification.unread && <span aria-label="Unread" className={styles.unreadDot} role="img" />}
              </div>
              <p>{notification.message}</p>
              <div className={styles.notificationMeta}><span className={styles.categoryLabel}>{notification.category}</span><time dateTime={notification.occurredAt} title={new Date(notification.occurredAt).toLocaleString()}>{formatNotificationTime(notification.occurredAt, now)}</time></div>
            </div>
            {notification.unread ? <button aria-label={`Mark ${notification.title} as read`} className={styles.markReadButton} onClick={() => void markOneRead(notification)} type="button"><FiCheck aria-hidden="true" /><span>Mark read</span></button> : <span className={styles.readLabel}><FiCheckCircle aria-hidden="true" />Read</span>}
          </article>
        ))}
        {!filteredNotifications.length && <div className={styles.emptyState}><span><FiUsers aria-hidden="true" /></span><h2>No notifications found</h2><p>Try another category or search term.</p></div>}
      </section>
      </>}
    </WorkspaceShell>
  );
}

export default Notifications;
