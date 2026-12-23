"use client";

import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from "react";
import { FiArrowDown, FiArrowUp, FiInfo, FiX } from "react-icons/fi";
import { money } from "../../lib/membership";
import {
  createPayoutSchedule,
  nairaToKobo,
  newIdempotencyKey,
  paymentMethodOptions,
  recordPayout,
  updatePayoutSchedule,
  type PaymentMethod,
} from "../../lib/money-actions";
import { formatDate, koboToNaira, todayInLagos, type ApiPayoutSchedule, type GroupData } from "../../lib/workspace-data";
import styles from "./payouts.module.css";

function Dialog({ title, eyebrow, description, busy, onClose, children }: {
  title: string;
  eyebrow: string;
  description: string;
  busy: boolean;
  onClose: () => void;
  children: ReactNode;
}) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !busy) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [busy, onClose]);
  return (
    <div className={styles.modalBackdrop} onMouseDown={(event) => { if (event.target === event.currentTarget && !busy) onClose(); }}>
      <section aria-labelledby="payout-dialog-title" aria-modal="true" className={styles.modal} role="dialog">
        <header className={styles.modalHeader}>
          <div><span className={styles.modalEyebrow}>{eyebrow}</span><h2 id="payout-dialog-title">{title}</h2><p>{description}</p></div>
          <button aria-label="Close" disabled={busy} onClick={onClose} type="button"><FiX aria-hidden="true" /></button>
        </header>
        {children}
      </section>
    </div>
  );
}

// ------------------------------------------------------------ rotation

type Interval = "monthly" | "biweekly" | "weekly";
const intervalLabels: Record<Interval, string> = { monthly: "Every month", biweekly: "Every 2 weeks", weekly: "Every week" };

/** The date `steps` intervals after `start`, keeping the day of the month (moved back in short months). */
function stepDate(start: string, interval: Interval, steps: number): string {
  const date = new Date(`${start}T00:00:00Z`);
  if (interval === "monthly") {
    const day = date.getUTCDate();
    const target = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + steps, 1));
    const daysInMonth = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
    target.setUTCDate(Math.min(day, daysInMonth));
    return target.toISOString().slice(0, 10);
  }
  date.setUTCDate(date.getUTCDate() + steps * (interval === "weekly" ? 7 : 14));
  return date.toISOString().slice(0, 10);
}

/** Suggestions from the circle's plan: its interval, the pot, and the next due date. */
function rotationDefaults(data: GroupData | undefined) {
  const today = todayInLagos();
  const members = (data?.members ?? [])
    .filter((member) => member.status === "active")
    .sort((left, right) => left.joinedAt.localeCompare(right.joinedAt));
  const plan = data?.dues[0]?.plan;
  const interval: Interval = plan?.frequency === "weekly" || plan?.frequency === "biweekly" ? plan.frequency : "monthly";
  const nextDue = (data?.dues ?? []).map((due) => due.dueDate).filter((date) => date >= today).sort()[0];
  const pot = plan ? koboToNaira(plan.amountKobo) * members.length : 0;
  return { order: members.map((member) => member.id), interval, firstDate: nextDue ?? today, amount: pot ? String(pot) : "" };
}

export function RotationDialog({ groups, onClose, onDone }: {
  /** Circles the user manages that have no payout slots yet. */
  groups: GroupData[];
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const initial = rotationDefaults(groups[0]);
  const [groupId, setGroupId] = useState(groups[0]?.group.id ?? "");
  const [order, setOrder] = useState(initial.order);
  const [interval, setPayoutInterval] = useState<Interval>(initial.interval);
  const [firstDate, setFirstDate] = useState(initial.firstDate);
  const [amount, setAmount] = useState(initial.amount);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  const group = groups.find((data) => data.group.id === groupId);
  const memberById = useMemo(() => new Map((group?.members ?? []).map((member) => [member.id, member])), [group]);

  function chooseGroup(id: string) {
    setGroupId(id);
    const next = rotationDefaults(groups.find((data) => data.group.id === id));
    setOrder(next.order);
    setPayoutInterval(next.interval);
    setFirstDate(next.firstDate);
    setAmount(next.amount);
  }

  function move(index: number, by: -1 | 1) {
    setOrder((current) => {
      const next = [...current];
      const [item] = next.splice(index, 1);
      next.splice(index + by, 0, item!);
      return next;
    });
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError("");
    const amountKobo = nairaToKobo(amount);
    if (!group || order.length === 0) return setError("This circle has no active members to pay out to.");
    if (amountKobo === null) return setError("Enter the amount each member receives.");
    if (!firstDate) return setError("Choose the date of the first payout.");
    setSaving(true);
    let created = 0;
    try {
      for (const [index, membershipId] of order.entries()) {
        await createPayoutSchedule(group.group.id, {
          memberId: membershipId,
          payoutPosition: index + 1,
          scheduledDate: stepDate(firstDate, interval, index),
          expectedAmountKobo: amountKobo,
        });
        created += 1;
      }
      onDone(`Payout rotation set for ${group.group.name}: ${created} members, first payout ${formatDate(firstDate)}.`);
    } catch (caught) {
      const reason = caught instanceof Error ? caught.message : "A payout slot couldn’t be saved.";
      if (created > 0) {
        onDone(`Only ${created} of ${order.length} payout slots were saved for ${group.group.name}. ${reason} Edit the schedule to add the rest.`);
      } else {
        setError(reason);
        setSaving(false);
      }
    }
  }

  return (
    <Dialog busy={saving} description="Choose who is paid out when. Each member receives the pot once, in this order." eyebrow="Payouts" onClose={onClose} title="Set up payout rotation">
      <form className={styles.payoutForm} noValidate onSubmit={(event) => void submit(event)}>
        <div className={styles.formGrid}>
          <label className={styles.fullField}><span>Circle <b>*</b></span>
            <select onChange={(event) => chooseGroup(event.currentTarget.value)} value={groupId}>
              {groups.map((data) => <option key={data.group.id} value={data.group.id}>{data.group.name}</option>)}
            </select>
          </label>
          <label><span>First payout <b>*</b></span><input onChange={(event) => setFirstDate(event.currentTarget.value)} type="date" value={firstDate} /></label>
          <label><span>Then</span>
            <select onChange={(event) => setPayoutInterval(event.currentTarget.value as Interval)} value={interval}>
              {(Object.keys(intervalLabels) as Interval[]).map((key) => <option key={key} value={key}>{intervalLabels[key]}</option>)}
            </select>
          </label>
          <label className={styles.fullField}><span>Each payout (₦) <b>*</b> <small>Suggested: contribution × members</small></span>
            <input inputMode="decimal" onChange={(event) => setAmount(event.currentTarget.value)} value={amount} />
          </label>
        </div>
        <ol aria-label="Payout order" className={styles.rotationList}>
          {order.map((membershipId, index) => {
            const member = memberById.get(membershipId);
            return (
              <li key={membershipId}>
                <span className={styles.rotationPosition}>#{index + 1}</span>
                <span className={styles.rotationName}>{member?.user.fullName ?? "Member"}</span>
                <span className={styles.rotationDate}>{firstDate ? formatDate(stepDate(firstDate, interval, index)) : "—"}</span>
                <span className={styles.rotationMoves}>
                  <button aria-label={`Move ${member?.user.fullName ?? "member"} earlier`} disabled={index === 0 || saving} onClick={() => move(index, -1)} type="button"><FiArrowUp aria-hidden="true" /></button>
                  <button aria-label={`Move ${member?.user.fullName ?? "member"} later`} disabled={index === order.length - 1 || saving} onClick={() => move(index, 1)} type="button"><FiArrowDown aria-hidden="true" /></button>
                </span>
              </li>
            );
          })}
          {!order.length && <li className={styles.rotationEmpty}>No active members in this circle yet.</li>}
        </ol>
        {error && <p className={styles.formError} role="alert">{error}</p>}
        <p className={styles.modalNote}><FiInfo aria-hidden="true" />Members see their own payout date on My Membership. You can change dates later.</p>
        <div className={styles.modalActions}>
          <button className={styles.cancelButton} disabled={saving} onClick={onClose} type="button">Cancel</button>
          <button className={styles.primaryButton} disabled={saving || !order.length} type="submit">{saving ? "Saving…" : `Save ${order.length} payout slots`}</button>
        </div>
      </form>
    </Dialog>
  );
}

// ------------------------------------------------------------ record

export function RecordPayoutDialog({ schedule, onClose, onDone }: {
  schedule: ApiPayoutSchedule;
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const today = todayInLagos();
  const [amount, setAmount] = useState(String(koboToNaira(schedule.expectedAmountKobo)));
  const [date, setDate] = useState(today);
  const [method, setMethod] = useState<PaymentMethod>("bank_transfer");
  const [reference, setReference] = useState("");
  const [notes, setNotes] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [idempotencyKey] = useState(newIdempotencyKey);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError("");
    const amountKobo = nairaToKobo(amount);
    if (amountKobo === null) return setError("Enter the amount paid out.");
    if (date > today) return setError("The payout date can’t be in the future.");
    setSaving(true);
    try {
      await recordPayout(schedule.id, {
        amountKobo,
        paymentDate: date,
        paymentMethod: method,
        reference: reference.trim() || undefined,
        notes: notes.trim() || undefined,
      }, idempotencyKey);
      onDone(`${money(amountKobo / 100)} paid out to ${schedule.member.fullName} from ${schedule.group.name}.`);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "The payout couldn’t be recorded.");
      setSaving(false);
    }
  }

  return (
    <Dialog busy={saving} description={`Position #${schedule.payoutPosition} in ${schedule.group.name}, scheduled for ${formatDate(schedule.scheduledDate)}.`} eyebrow="Record payout" onClose={onClose} title={`Pay out to ${schedule.member.fullName}`}>
      <form className={styles.payoutForm} noValidate onSubmit={(event) => void submit(event)}>
        <div className={styles.formGrid}>
          <label><span>Amount paid (₦) <b>*</b></span><input autoFocus inputMode="decimal" onChange={(event) => setAmount(event.currentTarget.value)} value={amount} /></label>
          <label><span>Date paid <b>*</b></span><input max={today} onChange={(event) => setDate(event.currentTarget.value)} type="date" value={date} /></label>
          <label><span>Method <b>*</b></span>
            <select onChange={(event) => setMethod(event.currentTarget.value as PaymentMethod)} value={method}>
              {paymentMethodOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
            </select>
          </label>
          <label><span>Reference <small>(optional)</small></span><input maxLength={160} onChange={(event) => setReference(event.currentTarget.value)} placeholder="Transfer reference" value={reference} /></label>
          <label className={styles.fullField}><span>Note <small>(optional)</small></span><input maxLength={500} onChange={(event) => setNotes(event.currentTarget.value)} value={notes} /></label>
        </div>
        {error && <p className={styles.formError} role="alert">{error}</p>}
        <p className={styles.modalNote}><FiInfo aria-hidden="true" />A payout is recorded once. {schedule.member.fullName} will see it on My Membership.</p>
        <div className={styles.modalActions}>
          <button className={styles.cancelButton} disabled={saving} onClick={onClose} type="button">Cancel</button>
          <button className={styles.primaryButton} disabled={saving} type="submit">{saving ? "Recording…" : "Record payout"}</button>
        </div>
      </form>
    </Dialog>
  );
}

// ------------------------------------------------------------ edit

export function EditPayoutDialog({ schedule, onClose, onDone }: {
  schedule: ApiPayoutSchedule;
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const [date, setDate] = useState(schedule.scheduledDate.slice(0, 10));
  const [position, setPosition] = useState(String(schedule.payoutPosition));
  const [amount, setAmount] = useState(String(koboToNaira(schedule.expectedAmountKobo)));
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const cancelled = schedule.status === "cancelled";

  async function save(changes: Parameters<typeof updatePayoutSchedule>[1], message: string) {
    setSaving(true);
    setError("");
    try {
      await updatePayoutSchedule(schedule.id, changes);
      onDone(message);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "The payout couldn’t be updated.");
      setSaving(false);
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    const amountKobo = nairaToKobo(amount);
    const payoutPosition = Number(position);
    if (amountKobo === null) return setError("Enter the payout amount.");
    if (!Number.isInteger(payoutPosition) || payoutPosition < 1) return setError("Position must be a whole number from 1.");
    if (!date) return setError("Choose a date.");
    void save(
      { scheduledDate: date, payoutPosition, expectedAmountKobo: amountKobo, ...(cancelled ? { status: "scheduled" as const } : {}) },
      `${schedule.member.fullName}’s payout ${cancelled ? "restored" : "updated"}: ${formatDate(date)}, ${money(amountKobo / 100)}.`,
    );
  }

  return (
    <Dialog busy={saving} description={`${schedule.group.name} · currently position #${schedule.payoutPosition} on ${formatDate(schedule.scheduledDate)}.`} eyebrow="Edit payout" onClose={onClose} title={`${schedule.member.fullName}’s payout`}>
      <form className={styles.payoutForm} noValidate onSubmit={submit}>
        <div className={styles.formGrid}>
          <label><span>Payout date <b>*</b></span><input autoFocus onChange={(event) => setDate(event.currentTarget.value)} type="date" value={date} /></label>
          <label><span>Position <b>*</b></span><input inputMode="numeric" onChange={(event) => setPosition(event.currentTarget.value)} value={position} /></label>
          <label className={styles.fullField}><span>Amount (₦) <b>*</b></span><input inputMode="decimal" onChange={(event) => setAmount(event.currentTarget.value)} value={amount} /></label>
        </div>
        {error && <p className={styles.formError} role="alert">{error}</p>}
        <div className={styles.modalActionsSplit}>
          {!cancelled && <button className={styles.dangerLink} disabled={saving} onClick={() => void save({ status: "cancelled" }, `${schedule.member.fullName}’s payout was cancelled.`)} type="button">Cancel this payout</button>}
          <span className={styles.modalActions}>
            <button className={styles.cancelButton} disabled={saving} onClick={onClose} type="button">Close</button>
            <button className={styles.primaryButton} disabled={saving} type="submit">{saving ? "Saving…" : cancelled ? "Restore payout" : "Save changes"}</button>
          </span>
        </div>
      </form>
    </Dialog>
  );
}
