import { apiSend, type BusinessRole } from "./money-actions";
import { apiGet } from "./workspace-data";

// The Settings page: the signed-in person's profile, password and sessions,
// their business profile and staff, and which notifications they see.

export type Profile = { id: string; fullName: string; email: string | null; phone: string | null; status: "active" | "inactive" | "suspended" };

export function updateProfile(changes: { fullName?: string; email?: string; phone?: string }) {
  return apiSend<Profile>("auth/me", "PATCH", changes);
}

/** Changes the password; every other session is signed out. */
export function changePassword(currentPassword: string, newPassword: string) {
  return apiSend<{ changed: true; signedOutSessions: number }>("auth/password", "POST", { currentPassword, newPassword });
}

export type Session = { id: string; userAgent: string | null; lastActiveAt: string; current: boolean };

// The web proxy adds the current session's token to these, so the server can
// tell which session is this one.
export function loadSessions() {
  return apiSend<Session[]>("auth/sessions", "POST", {});
}

export function signOutOtherSessions() {
  return apiSend<{ signedOutSessions: number }>("auth/sessions/sign-out-others", "POST", {});
}

export function deactivateAccount(password: string) {
  return apiSend<{ deactivated: true }>("auth/deactivate", "POST", { password });
}

export type Business = {
  id: string;
  name: string;
  businessType: string;
  description: string | null;
  phone: string | null;
  location: string | null;
  email: string | null;
  settlementBankName: string | null;
  settlementAccountNumber: string | null;
  settlementAccountName: string | null;
  membershipRole: BusinessRole;
};

export function loadBusinesses() {
  return apiGet<Business[]>("businesses");
}

export function updateBusiness(businessId: string, changes: Partial<Omit<Business, "id" | "membershipRole">>) {
  return apiSend<Business>(`businesses/${encodeURIComponent(businessId)}`, "PATCH", changes);
}

export type StaffMember = {
  id: string;
  role: BusinessRole;
  status: "active" | "invited" | "suspended";
  createdAt: string;
  user: { id: string; fullName: string; email: string | null; phone: string | null };
};

export function loadStaff(businessId: string) {
  return apiGet<StaffMember[]>(`businesses/${encodeURIComponent(businessId)}/members`);
}

export function addStaff(businessId: string, identifier: string, role: Exclude<BusinessRole, "owner">) {
  return apiSend<StaffMember>(`businesses/${encodeURIComponent(businessId)}/staff`, "POST", { identifier, role });
}

export function updateStaff(businessId: string, membershipId: string, changes: { role?: Exclude<BusinessRole, "owner">; status?: "active" | "suspended" }) {
  return apiSend<StaffMember>(`businesses/${encodeURIComponent(businessId)}/members/${encodeURIComponent(membershipId)}`, "PATCH", changes);
}

export type NotificationTopic = "payments" | "dues" | "payouts" | "members";

export function loadNotificationPreferences() {
  return apiGet<{ muted: NotificationTopic[] }>("notifications/preferences");
}

export function saveNotificationPreferences(muted: NotificationTopic[]) {
  return apiSend<{ muted: NotificationTopic[] }>("notifications/preferences", "PUT", { muted });
}

/** "Chrome on Mac" from a browser's user-agent string. */
export function describeDevice(userAgent: string | null): string {
  if (!userAgent) return "Unknown device";
  const browser = /Edg\//.test(userAgent) ? "Edge"
    : /OPR\/|Opera/.test(userAgent) ? "Opera"
      : /Firefox\//.test(userAgent) ? "Firefox"
        : /Chrome\/|CriOS\//.test(userAgent) ? "Chrome"
          : /Safari\//.test(userAgent) ? "Safari"
            : "Browser";
  const system = /iPhone/.test(userAgent) ? "iPhone"
    : /iPad/.test(userAgent) ? "iPad"
      : /Android/.test(userAgent) ? "Android"
        : /Mac OS X|Macintosh/.test(userAgent) ? "Mac"
          : /Windows/.test(userAgent) ? "Windows"
            : /Linux/.test(userAgent) ? "Linux"
              : "";
  return system ? `${browser} on ${system}` : browser;
}
