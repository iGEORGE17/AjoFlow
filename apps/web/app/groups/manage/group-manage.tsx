"use client";

import { useCallback, useEffect, useMemo, useState, type FormEvent, type ReactNode } from "react";
import Link from "next/link";
import {
  FiAlertTriangle,
  FiArchive,
  FiArrowLeft,
  FiCheckCircle,
  FiCopy,
  FiPause,
  FiPlay,
  FiUserMinus,
  FiUsers,
  FiX,
} from "react-icons/fi";
import WorkspaceShell from "../../workspace-shell";
import { archiveGroup, createPlan, removeMember, updateGroup, updatePlan, type GroupStatus } from "../../../lib/group-actions";
import { frequencyLabels, loadMembershipData, money, type ApiPlan, type MembershipData } from "../../../lib/membership";
import { canRecord, canReverse, loadBusinessRoles, nairaToKobo, type BusinessRole } from "../../../lib/money-actions";
import { apiGet, formatDate, hasFallenDue, koboToNaira, todayInLagos, type ApiGroup, type ApiMember } from "../../../lib/workspace-data";
import styles from "./group-manage.module.css";

type GroupDetail = ApiGroup & { inviteCode: string; maxMembers: number; paymentMethod: "cash" | "bank_transfer" | "both" };

const statusLabels: Record<GroupStatus, string> = {
  draft: "Draft",
  active: "Active",
  paused: "Paused",
  completed: "Completed",
  archived: "Archived",
};
const statusDescriptions: Record<GroupStatus, string> = {
  draft: "Not open yet. Members can’t join and no dues are created.",
  active: "Running. Members can join, and dues are created each period.",
  paused: "On hold. No new dues are created; anything already due is still owed.",
  completed: "Finished. No new dues are created; members keep their history.",
  archived: "Archived. Hidden from your active circles; its records are kept.",
};
const typeLabels: Record<ApiGroup["groupType"], string> = {
  rotational_ajo: "Rotating Ajo",
  fixed_savings: "Fixed Savings",
  general_contribution: "General Contribution",
  cooperative: "Cooperative",
};

const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

type StatusChange = { to: GroupStatus; label: string; title: string; body: string; icon: ReactNode; tone?: "danger" };

/** The status changes on offer from each status. */
function statusChanges(status: GroupStatus, canArchive: boolean): StatusChange[] {
  const open: StatusChange = { to: "active", label: "Open to members", icon: <FiPlay aria-hidden="true" />, title: "Open this circle?", body: "Members can join with the invitation code, and dues start from the plan’s start date." };
  const reopen: StatusChange = { to: "active", label: "Reopen", icon: <FiPlay aria-hidden="true" />, title: "Reopen this circle?", body: "Contributions start again from today. Members won’t be charged for the periods it was paused." };
  const pause: StatusChange = { to: "paused", label: "Pause collections", icon: <FiPause aria-hidden="true" />, title: "Pause this circle?", body: "No new dues are created while it’s paused, and upcoming dues are let go. Anything already due is still owed. You can reopen it at any time." };
  const complete: StatusChange = { to: "completed", label: "Mark completed", icon: <FiCheckCircle aria-hidden="true" />, title: "Mark this circle completed?", body: "Use this when the cycle has finished. No new dues are created; members keep their history. You can reopen it later." };
  const archive: StatusChange = { to: "archived", label: "Archive", icon: <FiArchive aria-hidden="true" />, tone: "danger", title: "Archive this circle?", body: "It stops collecting and leaves your active circles. Nothing is deleted, and an owner or admin can restore it." };
  const restore: StatusChange = { to: "paused", label: "Restore", icon: <FiPlay aria-hidden="true" />, title: "Restore this circle?", body: "It comes back paused, so nothing is collected until you reopen it." };
  const changes: Record<GroupStatus, StatusChange[]> = {
    draft: [open],
    active: [pause, complete],
    paused: [reopen, complete],
    completed: [reopen],
    archived: canArchive ? [restore] : [],
  };
  return [...changes[status], ...(canArchive && status !== "archived" ? [archive] : [])];
}

type MemberRow = { member: ApiMember; owes: number; upcomingDues: number; payoutSlot: number | null };

export default function GroupManage() {
  const [groupId, setGroupId] = useState("");
  const [group, setGroup] = useState<GroupDetail | null>(null);
  const [data, setData] = useState<MembershipData | null>(null);
  const [role, setRole] = useState<BusinessRole | undefined>();
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [notice, setNotice] = useState("");
  const [confirm, setConfirm] = useState<{ title: string; body: string; action: string; tone?: "danger"; run: () => Promise<string> } | null>(null);
  const [confirmError, setConfirmError] = useState("");
  const [confirmBusy, setConfirmBusy] = useState(false);

  const load = useCallback(async (quiet = false) => {
    const id = new URLSearchParams(window.location.search).get("groupId") ?? "";
    setGroupId(id);
    if (!id) {
      setLoadError("No circle was chosen. Open one from My Groups to manage it.");
      setIsLoading(false);
      return;
    }
    if (!quiet) setIsLoading(true);
    try {
      const [detail, membership, roles] = await Promise.all([
        apiGet<GroupDetail>(`groups/${encodeURIComponent(id)}`),
        loadMembershipData(id),
        loadBusinessRoles(),
      ]);
      setGroup(detail);
      setData(membership);
      setRole(roles.get(detail.business.id));
      setLoadError("");
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : "This circle couldn’t be loaded.");
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    // Loading on mount; the state updates happen after the requests resolve.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  useEffect(() => {
    if (!confirm) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !confirmBusy) setConfirm(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [confirm, confirmBusy]);

  const canManage = canRecord(role);
  const canArchive = canReverse(role);

  const memberRows = useMemo<MemberRow[]>(() => {
    if (!data) return [];
    const paid = new Map<string, number>();
    for (const record of data.contributions) {
      if (record.status === "confirmed" && record.due) paid.set(record.due.id, (paid.get(record.due.id) ?? 0) + koboToNaira(record.amountKobo));
    }
    return data.members
      .filter((member) => member.status === "active")
      .map((member) => {
        const dues = data.dues.filter((due) => due.member.id === member.user.id && ["pending", "partially_paid", "overdue"].includes(due.status));
        const owes = dues
          .filter((due) => hasFallenDue(due))
          .reduce((sum, due) => sum + Math.max(koboToNaira(due.expectedAmountKobo) - (paid.get(due.id) ?? 0), 0), 0);
        const slot = data.payoutSchedules.find((schedule) => schedule.member.id === member.user.id && ["scheduled", "due", "delayed"].includes(schedule.status));
        return {
          member,
          owes,
          upcomingDues: dues.filter((due) => !hasFallenDue(due) && due.status === "pending").length,
          payoutSlot: slot?.payoutPosition ?? null,
        };
      });
  }, [data]);

  function ask(options: NonNullable<typeof confirm>) {
    setConfirmError("");
    setConfirm(options);
  }

  async function runConfirm() {
    if (!confirm) return;
    setConfirmBusy(true);
    setConfirmError("");
    try {
      const message = await confirm.run();
      setConfirm(null);
      setNotice(message);
      await load(true);
    } catch (error) {
      setConfirmError(error instanceof Error ? error.message : "That change couldn’t be saved.");
    } finally {
      setConfirmBusy(false);
    }
  }

  function changeStatus(change: StatusChange) {
    if (!group) return;
    ask({
      title: change.title,
      body: change.body,
      action: change.label,
      tone: change.tone,
      run: async () => {
        if (change.to === "archived") await archiveGroup(group.id);
        else await updateGroup(group.id, { status: change.to });
        return `${group.name} is now ${statusLabels[change.to].toLowerCase()}.`;
      },
    });
  }

  function confirmRemove(row: MemberRow) {
    if (!group) return;
    const name = row.member.user.fullName;
    const parts = [
      row.owes > 0 ? `The ${money(row.owes)} they already owe stays owed.` : "They don’t owe anything right now.",
      row.upcomingDues > 0 ? `${row.upcomingDues} upcoming due${row.upcomingDues === 1 ? " is" : "s are"} cancelled.` : "",
      row.payoutSlot ? `Their payout slot (#${row.payoutSlot}) is cancelled.` : "",
      "They can rejoin later with the invitation code.",
    ].filter(Boolean);
    ask({
      title: `Remove ${name} from ${group.name}?`,
      body: parts.join(" "),
      action: "Remove member",
      tone: "danger",
      run: async () => {
        await removeMember(group.id, row.member.id);
        return `${name} was removed from ${group.name}.`;
      },
    });
  }

  async function copyInvite() {
    if (!group) return;
    const link = `${window.location.origin}/join?code=${encodeURIComponent(group.inviteCode)}`;
    try {
      await navigator.clipboard.writeText(link);
      setNotice("Invitation link copied.");
    } catch {
      setNotice(`Share this invitation link: ${link}`);
    }
  }

  const activeCount = memberRows.length;

  return (
    <WorkspaceShell activeSection="My Groups" breadcrumbDetail={group ? `Manage ${group.name}` : "Manage"}>
      <div className={styles.page}>
        <Link className={styles.backLink} href="/groups?tab=organizing"><FiArrowLeft aria-hidden="true" />Back to My Groups</Link>
        {notice && <div className={styles.notice} role="status"><span>{notice}</span><button aria-label="Dismiss message" onClick={() => setNotice("")} type="button"><FiX aria-hidden="true" /></button></div>}

        {isLoading ? <p className={styles.loading} role="status">Loading circle…</p>
          : loadError || !group || !data ? <section className={styles.card} role="alert"><h2>Couldn’t open this circle</h2><p className={styles.muted}>{loadError}</p><button className={styles.secondaryButton} onClick={() => void load()} type="button">Try again</button></section>
            : !canManage ? <section className={styles.card}><h2>Only organizers can manage {group.name}</h2><p className={styles.muted}>You can see your own contributions and payout on My Membership.</p><Link className={styles.secondaryButton} href={`/groups/membership?groupId=${encodeURIComponent(group.id)}`}>Open My Membership</Link></section>
              : <>
                <header className={styles.heading}>
                  <div>
                    <div className={styles.titleRow}>
                      <h1>{group.name}</h1>
                      <span className={`${styles.statusPill} ${styles[`status_${group.status}`] ?? ""}`}>{statusLabels[group.status]}</span>
                    </div>
                    <p>{typeLabels[group.groupType]} · {activeCount} of {group.maxMembers} members · {group.business.name}</p>
                  </div>
                  <div className={styles.headingActions}>
                    <button className={styles.codeChip} onClick={() => void copyInvite()} type="button"><FiCopy aria-hidden="true" />{group.inviteCode}</button>
                    <Link className={styles.secondaryButton} href={`/members/directory?groupId=${encodeURIComponent(group.id)}`}><FiUsers aria-hidden="true" />Member directory</Link>
                  </div>
                </header>

                <div className={styles.layout}>
                  <div className={styles.mainColumn}>
                    <DetailsCard group={group} activeCount={activeCount} onSaved={(message) => { setNotice(message); void load(true); }} />
                    <PlanCard group={group} plan={data.plan} onSaved={(message) => { setNotice(message); void load(true); }} />
                    <section aria-labelledby="members-title" className={styles.card}>
                      <header className={styles.cardHeader}><div><h2 id="members-title">Members</h2><p>{activeCount} active. Removing someone keeps what they already owe.</p></div></header>
                      {memberRows.length ? <div className={styles.tableScroll}><table className={styles.table}>
                        <thead><tr><th scope="col">Member</th><th scope="col">Joined</th><th className={styles.numeric} scope="col">Owes now</th><th scope="col">Payout</th><th scope="col"><span className={styles.visuallyHidden}>Actions</span></th></tr></thead>
                        <tbody>{memberRows.map((row) => <tr key={row.member.id}>
                          <td><strong>{row.member.user.fullName}</strong><small>{row.member.user.email ?? row.member.user.phone ?? ""}</small></td>
                          <td>{formatDate(row.member.joinedAt)}</td>
                          <td className={`${styles.numeric} ${row.owes > 0 ? styles.owes : ""}`}>{money(row.owes)}</td>
                          <td>{row.payoutSlot ? `#${row.payoutSlot}` : "—"}</td>
                          <td className={styles.actionCell}><button aria-label={`Remove ${row.member.user.fullName}`} className={styles.removeButton} onClick={() => confirmRemove(row)} type="button"><FiUserMinus aria-hidden="true" />Remove</button></td>
                        </tr>)}</tbody>
                      </table></div> : <p className={styles.muted}>No members yet. Share the invitation code <strong>{group.inviteCode}</strong> to let people join.</p>}
                    </section>
                  </div>

                  <aside className={styles.sideColumn}>
                    <section aria-labelledby="status-title" className={styles.card}>
                      <header className={styles.cardHeader}><div><h2 id="status-title">Status</h2><p>{statusDescriptions[group.status]}</p></div></header>
                      <div className={styles.statusActions}>
                        {statusChanges(group.status, canArchive).map((change) => (
                          <button className={change.tone === "danger" ? styles.dangerOutline : styles.secondaryButton} key={change.label} onClick={() => changeStatus(change)} type="button">{change.icon}{change.label}</button>
                        ))}
                      </div>
                      {!canArchive && <p className={styles.hint}>Only owners and admins can archive a circle.</p>}
                    </section>
                  </aside>
                </div>
              </>}
      </div>

      {confirm && <div className={styles.modalBackdrop} onMouseDown={(event) => { if (event.target === event.currentTarget && !confirmBusy) setConfirm(null); }}>
        <section aria-describedby="confirm-body" aria-labelledby="confirm-title" aria-modal="true" className={styles.dialog} role="alertdialog">
          <span className={`${styles.dialogIcon} ${confirm.tone === "danger" ? styles.dialogIconDanger : ""}`}>{confirm.tone === "danger" ? <FiAlertTriangle aria-hidden="true" /> : <FiCheckCircle aria-hidden="true" />}</span>
          <h2 id="confirm-title">{confirm.title}</h2>
          <p id="confirm-body">{confirm.body}</p>
          {confirmError && <p className={styles.formError} role="alert">{confirmError}</p>}
          <div className={styles.dialogActions}>
            <button autoFocus className={styles.secondaryButton} disabled={confirmBusy} onClick={() => setConfirm(null)} type="button">Cancel</button>
            <button className={confirm.tone === "danger" ? styles.dangerButton : styles.primaryButton} disabled={confirmBusy} onClick={() => void runConfirm()} type="button">{confirmBusy ? "Saving…" : confirm.action}</button>
          </div>
        </section>
      </div>}
    </WorkspaceShell>
  );
}

function DetailsCard({ group, activeCount, onSaved }: { group: GroupDetail; activeCount: number; onSaved: (message: string) => void }) {
  const [name, setName] = useState(group.name);
  const [description, setDescription] = useState(group.description ?? "");
  const [maxMembers, setMaxMembers] = useState(String(group.maxMembers));
  const [paymentMethod, setPaymentMethod] = useState(group.paymentMethod);
  const [startDate, setStartDate] = useState(group.startDate?.slice(0, 10) ?? "");
  const [endDate, setEndDate] = useState(group.endDate?.slice(0, 10) ?? "");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  const changes = {
    ...(name.trim() !== group.name && { name: name.trim() }),
    ...(description.trim() !== (group.description ?? "") && { description: description.trim() }),
    ...(Number(maxMembers) !== group.maxMembers && { maxMembers: Number(maxMembers) }),
    ...(paymentMethod !== group.paymentMethod && { paymentMethod }),
    ...(startDate && startDate !== (group.startDate?.slice(0, 10) ?? "") && { startDate }),
    ...(endDate && endDate !== (group.endDate?.slice(0, 10) ?? "") && { endDate }),
  };
  const dirty = Object.keys(changes).length > 0;
  const minimum = Math.max(2, activeCount);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError("");
    const limit = Number(maxMembers);
    if (name.trim().length < 2) return setError("The name needs at least 2 characters.");
    if (!Number.isInteger(limit) || limit < minimum || limit > 500) return setError(`The member limit must be a whole number from ${minimum} to 500.`);
    if (startDate && endDate && endDate < startDate) return setError("The end date can’t be before the start date.");
    setSaving(true);
    try {
      await updateGroup(group.id, changes);
      onSaved("Circle details saved.");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "The details couldn’t be saved.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <section aria-labelledby="details-title" className={styles.card}>
      <header className={styles.cardHeader}><div><h2 id="details-title">Circle details</h2><p>What members see when they join and on My Membership.</p></div></header>
      <form className={styles.form} noValidate onSubmit={(event) => void submit(event)}>
        <label className={styles.wide}><span>Name</span><input maxLength={160} onChange={(event) => setName(event.currentTarget.value)} value={name} /></label>
        <label className={styles.wide}><span>Description <small>(optional)</small></span><textarea maxLength={600} onChange={(event) => setDescription(event.currentTarget.value)} rows={3} value={description} /></label>
        <label><span>Member limit</span><input inputMode="numeric" max={500} min={minimum} onChange={(event) => setMaxMembers(event.currentTarget.value)} type="number" value={maxMembers} /><small>{activeCount} members now</small></label>
        <label><span>Payment method</span>
          <select onChange={(event) => setPaymentMethod(event.currentTarget.value as GroupDetail["paymentMethod"])} value={paymentMethod}>
            <option value="both">Cash or bank transfer</option>
            <option value="bank_transfer">Bank transfer only</option>
            <option value="cash">Cash only</option>
          </select>
        </label>
        <label><span>Start date</span><input onChange={(event) => setStartDate(event.currentTarget.value)} type="date" value={startDate} /></label>
        <label><span>End date <small>(optional)</small></span><input min={startDate || undefined} onChange={(event) => setEndDate(event.currentTarget.value)} type="date" value={endDate} /><small>No dues are created after it.</small></label>
        {error && <p className={`${styles.formError} ${styles.wide}`} role="alert">{error}</p>}
        <div className={`${styles.formActions} ${styles.wide}`}><button className={styles.primaryButton} disabled={!dirty || saving} type="submit">{saving ? "Saving…" : "Save details"}</button></div>
      </form>
    </section>
  );
}

function PlanCard({ group, plan, onSaved }: { group: GroupDetail; plan: ApiPlan | null; onSaved: (message: string) => void }) {
  const today = todayInLagos();
  const [amount, setAmount] = useState(plan ? String(koboToNaira(plan.amountKobo)) : "");
  const [grace, setGrace] = useState(String(plan?.gracePeriodDays ?? 0));
  const [frequency, setFrequency] = useState<ApiPlan["frequency"]>("monthly");
  const [startDate, setStartDate] = useState(group.startDate?.slice(0, 10) || today);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError("");
    const amountKobo = nairaToKobo(amount);
    const graceDays = Number(grace);
    if (amountKobo === null) return setError("Enter the contribution amount.");
    if (!Number.isInteger(graceDays) || graceDays < 0 || graceDays > 60) return setError("Grace period must be 0 to 60 days.");
    setSaving(true);
    try {
      if (plan) {
        await updatePlan(plan.id, {
          ...(amountKobo !== Number(plan.amountKobo) && { amountKobo }),
          ...(graceDays !== (plan.gracePeriodDays ?? 0) && { gracePeriodDays: graceDays }),
        });
        onSaved("Contribution plan updated. A new amount applies from the next due date.");
      } else {
        await createPlan(group.id, { amountKobo, frequency, startDate, dueDay: Number(startDate.slice(8, 10)), gracePeriodDays: graceDays });
        onSaved("Contribution plan created.");
      }
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "The plan couldn’t be saved.");
    } finally {
      setSaving(false);
    }
  }

  const dirty = !plan || nairaToKobo(amount) !== Number(plan.amountKobo) || Number(grace) !== (plan.gracePeriodDays ?? 0);

  return (
    <section aria-labelledby="plan-title" className={styles.card}>
      <header className={styles.cardHeader}><div>
        <h2 id="plan-title">Contribution plan</h2>
        <p>{plan
          ? `${capitalize(frequencyLabels[plan.frequency])}${plan.frequency === "monthly" && plan.dueDay ? `, due on day ${plan.dueDay}` : ""} · started ${formatDate(plan.startDate)}`
          : "This circle has no plan yet, so members don’t owe anything. Set one up to start collecting."}</p>
      </div></header>
      <form className={styles.form} noValidate onSubmit={(event) => void submit(event)}>
        <label><span>Amount per period (₦)</span><input inputMode="decimal" onChange={(event) => setAmount(event.currentTarget.value)} value={amount} /></label>
        <label><span>Grace period (days)</span><input inputMode="numeric" max={60} min={0} onChange={(event) => setGrace(event.currentTarget.value)} type="number" value={grace} /><small>Days after a due date before it counts as overdue.</small></label>
        {!plan && <>
          <label><span>How often</span>
            <select onChange={(event) => setFrequency(event.currentTarget.value as ApiPlan["frequency"])} value={frequency}>
              {(["monthly", "biweekly", "weekly", "daily"] as const).map((item) => <option key={item} value={item}>{capitalize(frequencyLabels[item])}</option>)}
            </select>
          </label>
          <label><span>First due date</span><input onChange={(event) => setStartDate(event.currentTarget.value)} type="date" value={startDate} /></label>
        </>}
        {plan && <p className={`${styles.hint} ${styles.wide}`}>A new amount applies to dues from the next due date. Dues already due keep the amount members agreed to.</p>}
        {error && <p className={`${styles.formError} ${styles.wide}`} role="alert">{error}</p>}
        <div className={`${styles.formActions} ${styles.wide}`}><button className={styles.primaryButton} disabled={!dirty || saving} type="submit">{saving ? "Saving…" : plan ? "Save plan" : "Create plan"}</button></div>
      </form>
    </section>
  );
}
