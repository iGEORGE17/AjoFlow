"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import {
  FiAlertTriangle,
  FiBell,
  FiBriefcase,
  FiCheck,
  FiChevronDown,
  FiLock,
  FiMonitor,
  FiShield,
  FiSmartphone,
  FiUser,
  FiUserPlus,
  FiUsers,
  FiX,
} from "react-icons/fi";
import WorkspaceShell from "../workspace-shell";
import styles from "./settings.module.css";
import { getUserInitials, useAuth } from "../auth-provider";
import {
  addStaff,
  changePassword,
  deactivateAccount,
  describeDevice,
  loadBusinesses,
  loadNotificationPreferences,
  loadSessions,
  loadStaff,
  saveNotificationPreferences,
  signOutOtherSessions,
  updateBusiness,
  updateProfile,
  updateStaff,
  type Business,
  type NotificationTopic,
  type Session,
  type StaffMember,
} from "../../lib/account-actions";
import { formatNotificationTime, reloadUnreadCount } from "../../lib/notifications";

type Role = Exclude<StaffMember["role"], "owner">;

const businessTypes = [
  { value: "ajo_organizer", label: "Ajo organizer" },
  { value: "savings_group", label: "Savings group" },
  { value: "cooperative", label: "Cooperative" },
  { value: "thrift_group", label: "Thrift group" },
  { value: "community_savings", label: "Community savings" },
  { value: "other", label: "Other" },
];
const roleLabels: Record<StaffMember["role"], string> = { owner: "Owner", admin: "Admin", staff: "Staff", viewer: "Viewer" };
const roleHelp: Record<Role, string> = {
  admin: "Everything, including staff and archiving",
  staff: "Records payments and runs circles",
  viewer: "Can look, can’t change anything",
};
const topics: Array<{ key: NotificationTopic; label: string; description: string }> = [
  { key: "payments", label: "Payments", description: "Payments recorded or reversed." },
  { key: "dues", label: "Dues", description: "Dues coming up and members overdue." },
  { key: "payouts", label: "Payouts", description: "Payouts coming up, late or sent." },
  { key: "members", label: "New members", description: "Someone joins one of your circles." },
];

const errorMessage = (error: unknown, fallback: string) => (error instanceof Error ? error.message : fallback);

function Settings() {
  const [notice, setNotice] = useState("");
  return (
    <WorkspaceShell activeSection="Settings">
      {notice && <div className={styles.notice} role="status"><span>{notice}</span><button aria-label="Dismiss message" onClick={() => setNotice("")} type="button"><FiX aria-hidden="true" /></button></div>}

      <section className={styles.pageHeading}>
        <div><span className={styles.eyebrow}>Workspace controls</span><h1>Settings</h1><p>Your business profile, staff access, notifications, and account security.</p></div>
      </section>

      <div className={styles.settingsGrid}>
        <div className={styles.settingsMain}>
          <BusinessSection onNotice={setNotice} />
          <ProfileSection onNotice={setNotice} />
          <PasswordSection onNotice={setNotice} />
        </div>
        <aside className={styles.settingsAside}>
          <PreferencesSection onNotice={setNotice} />
          <SessionsSection onNotice={setNotice} />
          <div className={styles.securityTip}><FiShield aria-hidden="true" /><p><strong>Keep your account secure</strong><br />Never share your password. AjoFlow staff will never ask for it.</p></div>
        </aside>
      </div>
    </WorkspaceShell>
  );
}

// ---------------------------------------------------------------- business

function BusinessSection({ onNotice }: { onNotice: (message: string) => void }) {
  const [businesses, setBusinesses] = useState<Business[] | null>(null);
  const [selectedId, setSelectedId] = useState("");
  const [loadError, setLoadError] = useState("");

  const load = useCallback(async () => {
    try {
      const list = await loadBusinesses();
      setBusinesses(list);
      setSelectedId((current) => (list.some((item) => item.id === current) ? current : list[0]?.id ?? ""));
      setLoadError("");
    } catch (error) {
      setLoadError(errorMessage(error, "Your business couldn’t be loaded."));
    }
  }, []);

  useEffect(() => {
    // Loading on mount; the state updates happen after the request resolves.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  const business = businesses?.find((item) => item.id === selectedId);

  return (
    <>
      <section aria-labelledby="business-profile-title" className={styles.settingsCard}>
        <header className={styles.cardHeader}>
          <span className={styles.sectionIcon}><FiBriefcase aria-hidden="true" /></span>
          <div><h2 id="business-profile-title">Business Profile</h2><p>Shown to members on their circle pages, with the account they pay into.</p></div>
          {businesses && businesses.length > 1 && <label className={styles.businessPicker}><span className={styles.visuallyHidden}>Business</span><span className={styles.selectWrap}><select onChange={(event) => setSelectedId(event.currentTarget.value)} value={selectedId}>{businesses.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select><FiChevronDown aria-hidden="true" /></span></label>}
        </header>
        {loadError ? <p className={styles.formError} role="alert">{loadError}</p>
          : !businesses ? <p className={styles.muted}>Loading…</p>
            : !business ? <div className={styles.emptyNote}><p>You don’t have a business yet. One is set up when you create your first circle.</p><Link className={styles.secondaryButton} href="/groups/new">Create a circle</Link></div>
              : <BusinessForm business={business} key={business.id} onSaved={(message) => { onNotice(message); void load(); }} />}
      </section>
      {business && <StaffSection business={business} key={`staff-${business.id}`} onNotice={onNotice} />}
    </>
  );
}

function BusinessForm({ business, onSaved }: { business: Business; onSaved: (message: string) => void }) {
  const canEdit = business.membershipRole === "owner" || business.membershipRole === "admin";
  const [form, setForm] = useState({
    name: business.name,
    businessType: business.businessType,
    phone: business.phone ?? "",
    email: business.email ?? "",
    location: business.location ?? "",
    description: business.description ?? "",
    settlementBankName: business.settlementBankName ?? "",
    settlementAccountNumber: business.settlementAccountNumber ?? "",
    settlementAccountName: business.settlementAccountName ?? "",
  });
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const set = (key: keyof typeof form) => (event: { currentTarget: { value: string } }) => {
    const { value } = event.currentTarget;
    setForm((current) => ({ ...current, [key]: value }));
  };
  const changes = Object.fromEntries(
    (Object.keys(form) as Array<keyof typeof form>)
      .filter((key) => form[key].trim() !== ((business[key] as string | null) ?? ""))
      .map((key) => [key, form[key].trim()]),
  );
  const dirty = Object.keys(changes).length > 0;
  const knownType = businessTypes.some((item) => item.value === form.businessType);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError("");
    if (form.name.trim().length < 2) return setError("The business name needs at least 2 characters.");
    if (form.settlementAccountNumber && !/^\d{10}$/.test(form.settlementAccountNumber.trim())) return setError("The account number must be 10 digits.");
    setSaving(true);
    try {
      await updateBusiness(business.id, changes);
      onSaved("Business profile saved.");
    } catch (caught) {
      setError(errorMessage(caught, "The business profile couldn’t be saved."));
    } finally {
      setSaving(false);
    }
  }

  return (
    <form className={styles.formGrid} noValidate onSubmit={(event) => void submit(event)}>
      <fieldset className={styles.fieldset} disabled={!canEdit || saving}>
        <label className={styles.field}><span>Business name</span><input maxLength={160} onChange={set("name")} value={form.name} /></label>
        <label className={styles.field}><span>Business category</span><span className={styles.selectWrap}><select onChange={set("businessType")} value={form.businessType}>{!knownType && <option value={form.businessType}>{form.businessType}</option>}{businessTypes.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}</select><FiChevronDown aria-hidden="true" /></span></label>
        <label className={styles.field}><span>Phone</span><input autoComplete="tel" inputMode="tel" onChange={set("phone")} placeholder="+2348012345678" value={form.phone} /></label>
        <label className={styles.field}><span>Email</span><input autoComplete="email" inputMode="email" onChange={set("email")} placeholder="hello@yourbusiness.com" value={form.email} /></label>
        <label className={`${styles.field} ${styles.fieldWide}`}><span>Location</span><input maxLength={160} onChange={set("location")} placeholder="City or market" value={form.location} /></label>
        <div className={`${styles.fieldWide} ${styles.subheading}`}><strong>Settlement account</strong><small>Members see this on My Membership as the account to pay into.</small></div>
        <label className={styles.field}><span>Bank</span><input maxLength={80} onChange={set("settlementBankName")} placeholder="e.g. GTBank" value={form.settlementBankName} /></label>
        <label className={styles.field}><span>Account number</span><input inputMode="numeric" maxLength={10} onChange={set("settlementAccountNumber")} placeholder="10 digits" value={form.settlementAccountNumber} /></label>
        <label className={`${styles.field} ${styles.fieldWide}`}><span>Account name</span><input maxLength={160} onChange={set("settlementAccountName")} placeholder="As it appears at the bank" value={form.settlementAccountName} /></label>
      </fieldset>
      {error && <p className={`${styles.formError} ${styles.fieldWide}`} role="alert">{error}</p>}
      {canEdit
        ? <div className={styles.formActions}><button className={styles.primaryButton} disabled={!dirty || saving} type="submit"><FiCheck aria-hidden="true" />{saving ? "Saving…" : "Save Business Profile"}</button></div>
        : <p className={`${styles.muted} ${styles.fieldWide}`}>Only the owner or an admin can change the business profile.</p>}
    </form>
  );
}

function StaffSection({ business, onNotice }: { business: Business; onNotice: (message: string) => void }) {
  const { user } = useAuth();
  const canManage = business.membershipRole === "owner" || business.membershipRole === "admin";
  const [staff, setStaff] = useState<StaffMember[] | null>(null);
  const [identifier, setIdentifier] = useState("");
  const [role, setRole] = useState<Role>("staff");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");

  const load = useCallback(async () => {
    try {
      setStaff(await loadStaff(business.id));
    } catch (caught) {
      setError(errorMessage(caught, "Staff couldn’t be loaded."));
    }
  }, [business.id]);

  useEffect(() => {
    // Loading on mount; the state updates happen after the request resolves.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  async function add(event: FormEvent) {
    event.preventDefault();
    setError("");
    if (identifier.trim().length < 3) return setError("Enter the email or phone number they sign in with.");
    setBusy("add");
    try {
      const added = await addStaff(business.id, identifier.trim(), role);
      setIdentifier("");
      onNotice(`${added.user.fullName} can now access ${business.name} as ${roleLabels[added.role].toLowerCase()}.`);
      await load();
    } catch (caught) {
      setError(errorMessage(caught, "They couldn’t be added."));
    } finally {
      setBusy("");
    }
  }

  async function change(member: StaffMember, changes: { role?: Role; status?: "active" | "suspended" }, message: string) {
    setError("");
    setBusy(member.id);
    try {
      await updateStaff(business.id, member.id, changes);
      onNotice(message);
      await load();
    } catch (caught) {
      setError(errorMessage(caught, "That change couldn’t be saved."));
    } finally {
      setBusy("");
    }
  }

  return (
    <section aria-labelledby="staff-title" className={styles.settingsCard}>
      <header className={styles.cardHeader}><span className={styles.sectionIcon}><FiUsers aria-hidden="true" /></span><div><h2 id="staff-title">Staff Management</h2><p>People who can work in {business.name}. They need an AjoFlow account first.</p></div></header>
      <ul className={styles.staffList}>
        {(staff ?? [])
          .slice()
          // The owner first, then everyone else by name.
          .sort((left, right) => Number(right.role === "owner") - Number(left.role === "owner") || left.user.fullName.localeCompare(right.user.fullName))
          .map((member) => {
          const self = member.user.id === user?.id;
          const editable = canManage && member.role !== "owner" && !self;
          const suspended = member.status === "suspended";
          return (
            <li className={`${styles.staffRow} ${suspended ? styles.staffSuspended : ""}`} key={member.id}>
              <span className={styles.staffAvatar}>{getUserInitials(member.user.fullName)}</span>
              <span className={styles.staffInfo}><strong>{member.user.fullName}{self ? " (you)" : ""}</strong><small>{member.user.email ?? member.user.phone ?? ""}</small></span>
              {editable && !suspended
                ? <label><span className={styles.visuallyHidden}>Role for {member.user.fullName}</span><span className={`${styles.selectWrap} ${styles.roleSelect}`}><select disabled={busy === member.id} onChange={(event) => { const next = event.currentTarget.value as Role; void change(member, { role: next }, `${member.user.fullName} is now ${roleLabels[next].toLowerCase()}.`); }} value={member.role}>{(Object.keys(roleHelp) as Role[]).map((item) => <option key={item} value={item}>{roleLabels[item]}</option>)}</select><FiChevronDown aria-hidden="true" /></span></label>
                : <span className={styles.roleTag}>{roleLabels[member.role]}</span>}
              {suspended ? <span className={styles.suspendedStatus}>Suspended</span> : <span className={styles.activeStatus}><i />Active</span>}
              {editable && <button className={styles.linkButton} disabled={busy === member.id} onClick={() => void change(member, { status: suspended ? "active" : "suspended" }, suspended ? `${member.user.fullName}’s access is restored.` : `${member.user.fullName} can no longer access ${business.name}.`)} type="button">{suspended ? "Restore" : "Suspend"}</button>}
            </li>
          );
        })}
        {!staff && !error && <li className={styles.muted}>Loading…</li>}
      </ul>
      {canManage && <form className={styles.addStaff} noValidate onSubmit={(event) => void add(event)}>
        <label className={styles.field}><span>Add someone</span><input autoComplete="off" onChange={(event) => setIdentifier(event.currentTarget.value)} placeholder="Their email or phone number" value={identifier} /></label>
        <label className={styles.field}><span>Role</span><span className={styles.selectWrap}><select onChange={(event) => setRole(event.currentTarget.value as Role)} value={role}>{(Object.keys(roleHelp) as Role[]).map((item) => <option key={item} value={item}>{roleLabels[item]}</option>)}</select><FiChevronDown aria-hidden="true" /></span></label>
        <button className={styles.secondaryButton} disabled={busy === "add"} type="submit"><FiUserPlus aria-hidden="true" />{busy === "add" ? "Adding…" : "Add"}</button>
        <small className={styles.roleHint}>{roleLabels[role]}: {roleHelp[role]}.</small>
      </form>}
      {error && <p className={styles.formError} role="alert">{error}</p>}
    </section>
  );
}

// ---------------------------------------------------------------- account

function ProfileSection({ onNotice }: { onNotice: (message: string) => void }) {
  const { user, updateUser } = useAuth();
  const [fullName, setFullName] = useState(user?.fullName ?? "");
  const [email, setEmail] = useState(user?.email ?? "");
  const [phone, setPhone] = useState(user?.phone ?? "");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  const changes = {
    ...(fullName.trim() !== (user?.fullName ?? "") && { fullName: fullName.trim() }),
    ...(email.trim().toLowerCase() !== (user?.email ?? "") && { email: email.trim() }),
    ...(phone.trim() !== (user?.phone ?? "") && { phone: phone.trim() }),
  };
  const dirty = Object.keys(changes).length > 0;

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError("");
    if (fullName.trim().length < 2) return setError("Your name needs at least 2 characters.");
    if (!email.trim() && !phone.trim()) return setError("Keep an email or a phone number: you sign in with one of them.");
    if (phone.trim() && !/^\+?[0-9]{10,15}$/.test(phone.trim())) return setError("Phone number must be 10 to 15 digits, optionally starting with +.");
    setSaving(true);
    try {
      const saved = await updateProfile(changes);
      updateUser({ id: saved.id, fullName: saved.fullName, email: saved.email, phone: saved.phone, status: saved.status });
      onNotice("Your profile is saved.");
    } catch (caught) {
      setError(errorMessage(caught, "Your profile couldn’t be saved."));
    } finally {
      setSaving(false);
    }
  }

  return (
    <section aria-labelledby="personal-profile-title" className={styles.settingsCard}>
      <header className={styles.cardHeader}><span className={styles.sectionIcon}><FiUser aria-hidden="true" /></span><div><h2 id="personal-profile-title">Personal Profile</h2><p>You can sign in with your email or your phone number.</p></div></header>
      <form className={styles.formGrid} noValidate onSubmit={(event) => void submit(event)}>
        <label className={`${styles.field} ${styles.fieldWide}`}><span>Full name</span><input autoComplete="name" maxLength={160} onChange={(event) => setFullName(event.currentTarget.value)} value={fullName} /></label>
        <label className={styles.field}><span>Email</span><input autoComplete="email" inputMode="email" onChange={(event) => setEmail(event.currentTarget.value)} type="email" value={email} /></label>
        <label className={styles.field}><span>Phone number</span><input autoComplete="tel" inputMode="tel" onChange={(event) => setPhone(event.currentTarget.value)} placeholder="+2348012345678" type="tel" value={phone} /></label>
        {error && <p className={`${styles.formError} ${styles.fieldWide}`} role="alert">{error}</p>}
        <div className={styles.formActions}><button className={styles.secondaryButton} disabled={!dirty || saving} type="submit">{saving ? "Saving…" : "Save Personal Profile"}</button></div>
      </form>
    </section>
  );
}

function PasswordSection({ onNotice }: { onNotice: (message: string) => void }) {
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError("");
    if (!current) return setError("Enter your current password.");
    if (next.length < 8) return setError("The new password needs at least 8 characters.");
    if (next !== confirm) return setError("The new passwords don’t match.");
    setSaving(true);
    try {
      const result = await changePassword(current, next);
      setCurrent("");
      setNext("");
      setConfirm("");
      onNotice(result.signedOutSessions > 0
        ? `Password changed. ${result.signedOutSessions} other session${result.signedOutSessions === 1 ? " was" : "s were"} signed out.`
        : "Password changed.");
    } catch (caught) {
      setError(errorMessage(caught, "Your password couldn’t be changed."));
    } finally {
      setSaving(false);
    }
  }

  return (
    <section aria-labelledby="security-title" className={styles.settingsCard}>
      <header className={styles.cardHeader}><span className={styles.sectionIcon}><FiLock aria-hidden="true" /></span><div><h2 id="security-title">Password &amp; Security</h2><p>Changing your password signs you out on every other device.</p></div></header>
      <form className={styles.formGrid} noValidate onSubmit={(event) => void submit(event)}>
        <label className={`${styles.field} ${styles.fieldWide}`}><span>Current password</span><input autoComplete="current-password" onChange={(event) => setCurrent(event.currentTarget.value)} type="password" value={current} /></label>
        <label className={styles.field}><span>New password</span><input autoComplete="new-password" onChange={(event) => setNext(event.currentTarget.value)} type="password" value={next} /><small>At least 8 characters.</small></label>
        <label className={styles.field}><span>Confirm new password</span><input autoComplete="new-password" onChange={(event) => setConfirm(event.currentTarget.value)} type="password" value={confirm} /></label>
        {error && <p className={`${styles.formError} ${styles.fieldWide}`} role="alert">{error}</p>}
        <div className={styles.formActions}><button className={styles.secondaryButton} disabled={saving} type="submit">{saving ? "Updating…" : "Update Password"}</button></div>
      </form>
    </section>
  );
}

function PreferencesSection({ onNotice }: { onNotice: (message: string) => void }) {
  const [muted, setMuted] = useState<NotificationTopic[] | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    loadNotificationPreferences()
      .then((preferences) => setMuted(preferences.muted))
      .catch((caught: unknown) => setError(errorMessage(caught, "Preferences couldn’t be loaded.")));
  }, []);

  async function toggle(topic: (typeof topics)[number]) {
    if (!muted) return;
    const previous = muted;
    const next = muted.includes(topic.key) ? muted.filter((item) => item !== topic.key) : [...muted, topic.key];
    setMuted(next);
    setError("");
    try {
      await saveNotificationPreferences(next);
      reloadUnreadCount();
      onNotice(`${topic.label} notifications ${next.includes(topic.key) ? "turned off" : "turned on"}.`);
    } catch (caught) {
      setMuted(previous);
      setError(errorMessage(caught, "That preference couldn’t be saved."));
    }
  }

  return (
    <section aria-labelledby="preferences-title" className={styles.settingsCard}>
      <header className={styles.cardHeader}><span className={styles.sectionIcon}><FiBell aria-hidden="true" /></span><div><h2 id="preferences-title">Notification Preferences</h2><p>What appears in Notifications and the bell count.</p></div></header>
      <div className={styles.preferenceList}>
        {topics.map((topic) => {
          const on = muted ? !muted.includes(topic.key) : true;
          return (
            <div className={styles.preferenceRow} key={topic.key}>
              <span><strong>{topic.label}</strong><small>{topic.description}</small></span>
              <button aria-checked={on} aria-label={topic.label} className={`${styles.switch} ${on ? styles.switchOn : ""}`} disabled={!muted} onClick={() => void toggle(topic)} role="switch" type="button"><i /></button>
            </div>
          );
        })}
      </div>
      {error && <p className={styles.formError} role="alert">{error}</p>}
      <p className={styles.muted}>Text message and email alerts aren’t available yet.</p>
    </section>
  );
}

function SessionsSection({ onNotice }: { onNotice: (message: string) => void }) {
  const { logout } = useAuth();
  const [sessions, setSessions] = useState<Session[] | null>(null);
  const [now, setNow] = useState(() => new Date());
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [dialog, setDialog] = useState(false);
  const [password, setPassword] = useState("");
  const [dialogError, setDialogError] = useState("");
  const [deactivating, setDeactivating] = useState(false);

  const load = useCallback(async () => {
    try {
      setSessions(await loadSessions());
      setNow(new Date());
    } catch (caught) {
      setError(errorMessage(caught, "Sessions couldn’t be loaded."));
    }
  }, []);

  useEffect(() => {
    // Loading on mount; the state updates happen after the request resolves.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  useEffect(() => {
    if (!dialog) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !deactivating) setDialog(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [dialog, deactivating]);

  async function signOutOthers() {
    setBusy(true);
    setError("");
    try {
      const result = await signOutOtherSessions();
      onNotice(result.signedOutSessions > 0 ? `Signed out of ${result.signedOutSessions} other session${result.signedOutSessions === 1 ? "" : "s"}.` : "No other sessions were signed in.");
      await load();
    } catch (caught) {
      setError(errorMessage(caught, "Other sessions couldn’t be signed out."));
    } finally {
      setBusy(false);
    }
  }

  async function deactivate(event: FormEvent) {
    event.preventDefault();
    if (!password) return setDialogError("Enter your password to confirm.");
    setDeactivating(true);
    setDialogError("");
    try {
      await deactivateAccount(password);
      await logout();
    } catch (caught) {
      setDialogError(errorMessage(caught, "Your account couldn’t be deactivated."));
      setDeactivating(false);
    }
  }

  const others = (sessions ?? []).filter((session) => !session.current).length;

  return (
    <section aria-labelledby="sessions-title" className={styles.settingsCard}>
      <header className={styles.cardHeader}><span className={styles.sectionIcon}><FiShield aria-hidden="true" /></span><div><h2 id="sessions-title">Active Sessions &amp; Account</h2><p>Devices signed in to your account.</p></div></header>
      {(sessions ?? []).map((session) => {
        const mobile = /iPhone|Android|iPad/.test(session.userAgent ?? "");
        return (
          <div className={styles.sessionRow} key={session.id}>
            <span className={styles.deviceIcon}>{mobile ? <FiSmartphone aria-hidden="true" /> : <FiMonitor aria-hidden="true" />}</span>
            <span><strong>{describeDevice(session.userAgent)}</strong><small>{session.current ? "Active now" : `Last active ${formatNotificationTime(session.lastActiveAt, now).toLowerCase()}`}</small></span>
            {session.current && <span className={styles.currentSession}>This device</span>}
          </div>
        );
      })}
      {!sessions && !error && <p className={styles.muted}>Loading…</p>}
      {error && <p className={styles.formError} role="alert">{error}</p>}
      <button className={styles.signOutButton} disabled={busy || others === 0} onClick={() => void signOutOthers()} type="button">{busy ? "Signing out…" : others > 0 ? `Sign Out ${others} Other Device${others === 1 ? "" : "s"}` : "No Other Devices Signed In"}</button>
      <div className={styles.dangerArea}><div><strong>Deactivate Account</strong><small>Close your account and sign out everywhere.</small></div><button className={styles.dangerButton} onClick={() => { setPassword(""); setDialogError(""); setDialog(true); }} type="button">Deactivate</button></div>

      {dialog && <div className={styles.modalBackdrop} onMouseDown={(event) => { if (event.target === event.currentTarget && !deactivating) setDialog(false); }}>
        <form aria-labelledby="deactivate-title" aria-modal="true" className={styles.confirmDialog} noValidate onSubmit={(event) => void deactivate(event)} role="dialog">
          <span className={styles.warningIcon}><FiAlertTriangle aria-hidden="true" /></span>
          <h2 id="deactivate-title">Deactivate your account?</h2>
          <p>You’ll be signed out everywhere and won’t be able to sign in again. Your payment history stays with the circles you belong to. If you organize circles that are still running, complete or archive them first.</p>
          <label className={styles.field}><span>Your password</span><input autoComplete="current-password" autoFocus onChange={(event) => setPassword(event.currentTarget.value)} type="password" value={password} /></label>
          {dialogError && <p className={styles.formError} role="alert">{dialogError}</p>}
          <div className={styles.dialogActions}><button className={styles.secondaryButton} disabled={deactivating} onClick={() => setDialog(false)} type="button">Keep my account</button><button className={styles.dangerButtonSolid} disabled={deactivating} type="submit">{deactivating ? "Deactivating…" : "Deactivate account"}</button></div>
        </form>
      </div>}
    </section>
  );
}

export default Settings;
