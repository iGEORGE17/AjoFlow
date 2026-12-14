"use client";

import { useState, type FormEvent } from "react";
import { FiAlertTriangle, FiCheck, FiChevronDown, FiLock, FiShield, FiSmartphone, FiUser, FiUsers, FiX } from "react-icons/fi";
import WorkspaceShell from "../workspace-shell";
import styles from "./settings.module.css";
import { getUserInitials, useAuth } from "../auth-provider";

type PreferenceKey = "reminders" | "summary" | "payoutAlerts";

function Settings() {
  const { user } = useAuth();
  const [businessName, setBusinessName] = useState("Lagos Thrift Hub");
  const [category, setCategory] = useState("Savings group");
  const [bank, setBank] = useState("GTBank • 0123456789");
  const [fullName, setFullName] = useState(user?.fullName ?? "");
  const [phone, setPhone] = useState(user?.phone ?? "");
  const [preferences, setPreferences] = useState<Record<PreferenceKey, boolean>>({ reminders: true, summary: false, payoutAlerts: true });
  const [notice, setNotice] = useState("");
  const [dialog, setDialog] = useState<"deactivate" | null>(null);
  const initials = getUserInitials(user?.fullName ?? "");

  function submitProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setNotice("Business profile changes saved in this preview.");
  }

  function submitPersonal(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setNotice("Personal profile changes saved in this preview.");
  }

  function submitSecurity(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setNotice("Password changes are not connected in this preview.");
    event.currentTarget.reset();
  }

  function togglePreference(key: PreferenceKey) {
    setPreferences((current) => ({ ...current, [key]: !current[key] }));
    const labels: Record<PreferenceKey, string> = { reminders: "SMS & WhatsApp payment reminders", summary: "Daily overdue summary email", payoutAlerts: "Payout schedule alerts" };
    setNotice(`${labels[key]} preference updated in this preview.`);
  }

  return (
    <WorkspaceShell activeSection="Settings">
      {notice && <div className={styles.notice} role="status"><span>{notice}</span><button aria-label="Dismiss message" onClick={() => setNotice("")} type="button"><FiX aria-hidden="true" /></button></div>}

      <section className={styles.pageHeading}>
        <div><span className={styles.eyebrow}>Workspace controls</span><h1>Settings</h1><p>Manage your business profile, staff access, notifications, and account security.</p></div>
      </section>

      <div className={styles.settingsGrid}>
        <div className={styles.settingsMain}>
          <section className={styles.settingsCard} aria-labelledby="business-profile-title">
            <header className={styles.cardHeader}><span className={styles.sectionIcon}><FiUsers aria-hidden="true" /></span><div><h2 id="business-profile-title">Business Profile</h2><p>These details appear on member instructions and receipts.</p></div></header>
            <form className={styles.formGrid} onSubmit={submitProfile}>
              <label className={styles.field}><span>Business name</span><input onChange={(event) => setBusinessName(event.currentTarget.value)} required value={businessName} /></label>
              <label className={styles.field}><span>Business category</span><span className={styles.selectWrap}><select onChange={(event) => setCategory(event.currentTarget.value)} value={category}><option>Savings group</option><option>Cooperative</option><option>Community association</option><option>Other</option></select><FiChevronDown aria-hidden="true" /></span></label>
              <label className={`${styles.field} ${styles.fieldWide}`}><span>Settlement bank account</span><input onChange={(event) => setBank(event.currentTarget.value)} value={bank} /><small>Displayed to members when they make a contribution.</small></label>
              <div className={styles.formActions}><button className={styles.primaryButton} type="submit"><FiCheck aria-hidden="true" />Save Business Profile</button></div>
            </form>
          </section>

          <section className={styles.settingsCard} aria-labelledby="personal-profile-title">
            <header className={styles.cardHeader}><span className={styles.sectionIcon}><FiUser aria-hidden="true" /></span><div><h2 id="personal-profile-title">Personal Profile</h2><p>Your organizer account details.</p></div></header>
            <form className={styles.formGrid} onSubmit={submitPersonal}>
              <label className={styles.field}><span>Full name</span><input onChange={(event) => setFullName(event.currentTarget.value)} required value={fullName} /></label>
              <label className={styles.field}><span>Phone number</span><input autoComplete="tel" onChange={(event) => setPhone(event.currentTarget.value)} required type="tel" value={phone} /></label>
              <div className={styles.formActions}><button className={styles.secondaryButton} type="submit">Save Personal Profile</button></div>
            </form>
          </section>

          <section className={styles.settingsCard} aria-labelledby="security-title">
            <header className={styles.cardHeader}><span className={styles.sectionIcon}><FiLock aria-hidden="true" /></span><div><h2 id="security-title">Password &amp; Security</h2><p>Choose a strong password to protect your organizer account.</p></div></header>
            <form className={styles.formGrid} onSubmit={submitSecurity}>
              <label className={styles.field}><span>Current password</span><input autoComplete="current-password" minLength={6} required type="password" /></label>
              <label className={styles.field}><span>New password</span><input autoComplete="new-password" minLength={8} required type="password" /></label>
              <div className={styles.formActions}><button className={styles.secondaryButton} type="submit">Update Password</button></div>
            </form>
          </section>

          <section className={styles.settingsCard} aria-labelledby="staff-title">
            <header className={styles.cardHeader}><span className={styles.sectionIcon}><FiUsers aria-hidden="true" /></span><div><h2 id="staff-title">Staff Management</h2><p>People with access to your organizer workspace.</p></div><span className={styles.planLabel}>Business Plan</span></header>
            <div className={styles.staffRow}><span className={styles.staffAvatar}>{initials}</span><span className={styles.staffInfo}><strong>{user?.fullName}</strong><small>Signed-in account</small></span><span className={styles.activeStatus}><i />Active</span></div>
          </section>
        </div>

        <aside className={styles.settingsAside}>
          <section className={styles.settingsCard} aria-labelledby="preferences-title">
            <header className={styles.cardHeader}><span className={styles.sectionIcon}><FiSmartphone aria-hidden="true" /></span><div><h2 id="preferences-title">Notification Preferences</h2><p>Choose which updates reach you.</p></div></header>
            <div className={styles.preferenceList}>
              <Preference label="SMS & WhatsApp payment reminders" description="When a member’s contribution is due." checked={preferences.reminders} onChange={() => togglePreference("reminders")} />
              <Preference label="Daily overdue summary email" description="A morning summary of late contributions." checked={preferences.summary} onChange={() => togglePreference("summary")} />
              <Preference label="Payout schedule alerts" description="48 hours before a scheduled payout." checked={preferences.payoutAlerts} onChange={() => togglePreference("payoutAlerts")} />
            </div>
          </section>

          <section className={styles.settingsCard} aria-labelledby="sessions-title">
            <header className={styles.cardHeader}><span className={styles.sectionIcon}><FiShield aria-hidden="true" /></span><div><h2 id="sessions-title">Active Sessions &amp; Account</h2><p>Review access to your organizer account.</p></div></header>
            <div className={styles.sessionRow}><span className={styles.deviceIcon}><FiSmartphone aria-hidden="true" /></span><span><strong>Chrome</strong><small>Lagos, Nigeria · Last active 2 mins ago</small></span><span className={styles.currentSession}>This device</span></div>
            <button className={styles.signOutButton} onClick={() => setNotice("Other-device sign out is not connected in this preview.")} type="button">Sign Out Other Devices</button>
            <div className={styles.dangerArea}><div><strong>Deactivate Account</strong><small>Close this organizer account and remove workspace access.</small></div><button className={styles.dangerButton} onClick={() => setDialog("deactivate")} type="button">Deactivate</button></div>
          </section>

          <div className={styles.securityTip}><FiShield aria-hidden="true" /><p><strong>Keep your account secure</strong><br />Never share your password or verification code with anyone.</p></div>
        </aside>
      </div>

      {dialog && <div className={styles.modalBackdrop} onMouseDown={(event) => { if (event.target === event.currentTarget) setDialog(null); }}><section aria-labelledby="deactivate-title" aria-modal="true" className={styles.confirmDialog} role="dialog"><span className={styles.warningIcon}><FiAlertTriangle aria-hidden="true" /></span><h2 id="deactivate-title">Deactivate account?</h2><p>Account deactivation is not connected in this preview. No account or workspace data will be changed.</p><div className={styles.dialogActions}><button className={styles.secondaryButton} onClick={() => setDialog(null)} type="button">Cancel</button><button className={styles.dangerButton} onClick={() => { setDialog(null); setNotice("Account deactivation is unavailable in this preview."); }} type="button">Close preview</button></div></section></div>}
    </WorkspaceShell>
  );
}

function Preference({ label, description, checked, onChange }: { label: string; description: string; checked: boolean; onChange: () => void }) {
  return <div className={styles.preferenceRow}><span><strong>{label}</strong><small>{description}</small></span><button aria-checked={checked} aria-label={`${label}: ${checked ? "on" : "off"}`} className={`${styles.switch} ${checked ? styles.switchOn : ""}`} onClick={onChange} role="switch" type="button"><i /></button></div>;
}

export default Settings;
