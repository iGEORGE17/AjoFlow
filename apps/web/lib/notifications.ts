import { useEffect, useSyncExternalStore } from "react";
import { apiFetch } from "./api-fetch";

// The signed-in user's notifications, from GET /api/v1/notifications. The
// unread count is shared: the sidebar badge, the top bar bell and the
// notifications page all show the same number, and marking something read
// updates every one of them.

export type NotificationCategory = "Contributions" | "Payouts" | "Members" | "Support";

export type NotificationItem = {
  key: string;
  category: NotificationCategory;
  title: string;
  message: string;
  occurredAt: string;
  unread: boolean;
  href: string | null;
};

export type NotificationFeed = { items: NotificationItem[]; unreadCount: number };

type ApiResult<T> = { success?: boolean; data?: T; error?: { message?: string } };

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await apiFetch(`/api/v1/${path}`, {
    ...init,
    headers: init?.body ? { "Content-Type": "application/json" } : undefined,
  });
  const result = (await response.json().catch(() => ({}))) as ApiResult<T>;
  if (!response.ok || result.success !== true || result.data === undefined) {
    throw new Error(result.error?.message ?? "Notifications are unavailable right now.");
  }
  return result.data;
}

// ------------------------------------------------------------ unread count

/** Refetches the count when it is older than this. */
const MAX_AGE_MS = 30_000;
let unreadCount: number | null = null;
let fetchedAt = 0;
let inFlight: Promise<void> | null = null;
const listeners = new Set<() => void>();

function setUnreadCount(count: number) {
  unreadCount = count;
  fetchedAt = Date.now();
  for (const listener of listeners) listener();
}

function refreshUnreadCount(force = false) {
  if (inFlight || (!force && unreadCount !== null && Date.now() - fetchedAt < MAX_AGE_MS)) return;
  inFlight = request<{ unreadCount: number }>("notifications/unread-count")
    .then((data) => setUnreadCount(data.unreadCount))
    // The badge just stays as it was; the notifications page shows errors.
    .catch(() => undefined)
    .finally(() => {
      inFlight = null;
    });
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** The number of unread notifications, or null until it has loaded. */
export function useUnreadNotificationCount(): number | null {
  const count = useSyncExternalStore(subscribe, () => unreadCount, () => null);
  useEffect(() => {
    refreshUnreadCount();
    const refresh = () => {
      if (document.visibilityState === "visible") refreshUnreadCount();
    };
    const timer = window.setInterval(refresh, 60_000);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, []);
  return count;
}

/** "3", or "99+" when there are more than fit in a badge. */
export function badgeText(count: number): string {
  return count > 99 ? "99+" : String(count);
}

// ------------------------------------------------------------------ feed

export async function loadNotifications(): Promise<NotificationFeed> {
  const feed = await request<NotificationFeed>("notifications");
  setUnreadCount(feed.unreadCount);
  return feed;
}

export async function markNotificationsRead(keys: string[]): Promise<void> {
  const data = await request<{ unreadCount: number }>("notifications/read", {
    method: "POST",
    body: JSON.stringify({ keys }),
  });
  setUnreadCount(data.unreadCount);
}

export async function markAllNotificationsRead(): Promise<void> {
  const data = await request<{ unreadCount: number }>("notifications/read-all", { method: "POST", body: "{}" });
  setUnreadCount(data.unreadCount);
}

/** Forces the shared count to reload, e.g. after a failed update. */
export function reloadUnreadCount(): void {
  refreshUnreadCount(true);
}

// ------------------------------------------------------------------ time

const timeFormat = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit" });
const weekdayFormat = new Intl.DateTimeFormat("en-GB", { weekday: "long" });
const dateFormat = new Intl.DateTimeFormat("en-US", { month: "short", day: "2-digit", year: "numeric" });

/** "Just now", "18 minutes ago", "Yesterday at 16:20", "Dec 07, 2026". */
export function formatNotificationTime(iso: string, now: Date): string {
  const time = new Date(iso);
  const minutes = Math.floor((now.getTime() - time.getTime()) / 60_000);
  if (minutes < 1) return "Just now";
  if (minutes < 60) return `${minutes} minute${minutes === 1 ? "" : "s"} ago`;
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const dayMs = 24 * 60 * 60 * 1000;
  if (time.getTime() >= startOfToday) {
    const hours = Math.floor(minutes / 60);
    return `${hours} hour${hours === 1 ? "" : "s"} ago`;
  }
  if (time.getTime() >= startOfToday - dayMs) return `Yesterday at ${timeFormat.format(time)}`;
  if (time.getTime() >= startOfToday - 6 * dayMs) return `${weekdayFormat.format(time)} at ${timeFormat.format(time)}`;
  return dateFormat.format(time);
}
