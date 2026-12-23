"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import { FiInfo, FiX } from "react-icons/fi";
import { money } from "../../lib/membership";
import {
  newIdempotencyKey,
  nairaToKobo,
  paymentMethodOptions,
  recordContribution,
  type PaymentMethod,
} from "../../lib/money-actions";
import { formatDate, hasFallenDue, koboToNaira, todayInLagos, type GroupData } from "../../lib/workspace-data";
import styles from "./contributions.module.css";

const OPEN_STATUSES = new Set(["pending", "partially_paid", "overdue"]);

export type RecordPaymentTarget = { groupId?: string; memberUserId?: string; dueId?: string };

type OpenDue = { id: string; dueDate: string; remaining: number; overdue: boolean };

/** Dues the member still owes something on, oldest first. */
function openDuesFor(data: GroupData | undefined, memberUserId: string | undefined): OpenDue[] {
  if (!data || !memberUserId) return [];
  const paid = new Map<string, number>();
  for (const record of data.contributions) {
    if (record.status === "confirmed" && record.due) paid.set(record.due.id, (paid.get(record.due.id) ?? 0) + koboToNaira(record.amountKobo));
  }
  return data.dues
    .filter((due) => due.member.id === memberUserId && OPEN_STATUSES.has(due.status))
    .map((due) => ({
      id: due.id,
      dueDate: due.dueDate,
      remaining: Math.max(koboToNaira(due.expectedAmountKobo) - (paid.get(due.id) ?? 0), 0),
      overdue: due.status === "overdue",
    }))
    .filter((due) => due.remaining > 0)
    .sort((left, right) => left.dueDate.localeCompare(right.dueDate));
}

/** The due to pay by default: the oldest one already due, else the next one. */
function defaultDue(dues: OpenDue[], preferred?: string): OpenDue | undefined {
  return dues.find((due) => due.id === preferred) ?? dues.find((due) => hasFallenDue(due)) ?? dues[0];
}

const activeMembers = (data: GroupData | undefined) =>
  (data?.members ?? []).filter((member) => member.status === "active");

export default function RecordPaymentDialog({
  groups,
  target,
  onClose,
  onRecorded,
}: {
  /** Circles the user may record payments in. */
  groups: GroupData[];
  target?: RecordPaymentTarget;
  onClose: () => void;
  onRecorded: (message: string) => void;
}) {
  const today = todayInLagos();
  const initialGroup = groups.find((data) => data.group.id === target?.groupId) ?? groups[0];
  const initialMember = activeMembers(initialGroup).find((member) => member.user.id === target?.memberUserId);
  const initialDue = defaultDue(openDuesFor(initialGroup, initialMember?.user.id), target?.dueId);

  const [groupId, setGroupId] = useState(initialGroup?.group.id ?? "");
  const [membershipId, setMembershipId] = useState(initialMember?.id ?? "");
  const [dueId, setDueId] = useState(initialDue?.id ?? "");
  const [amount, setAmount] = useState(initialDue ? String(initialDue.remaining) : "");
  const [method, setMethod] = useState<PaymentMethod>("bank_transfer");
  const [reference, setReference] = useState("");
  const [date, setDate] = useState(today);
  const [notes, setNotes] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  // One key per dialog: retrying after a lost response can't record twice.
  const [idempotencyKey] = useState(newIdempotencyKey);

  const group = groups.find((data) => data.group.id === groupId);
  const members = useMemo(() => activeMembers(group), [group]);
  const member = members.find((item) => item.id === membershipId);
  const dues = useMemo(() => openDuesFor(group, member?.user.id), [group, member]);
  const due = dues.find((item) => item.id === dueId);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !saving) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, saving]);

  function chooseGroup(id: string) {
    setGroupId(id);
    setMembershipId("");
    setDueId("");
    setAmount("");
  }

  function chooseMember(id: string) {
    setMembershipId(id);
    const next = defaultDue(openDuesFor(group, members.find((item) => item.id === id)?.user.id));
    setDueId(next?.id ?? "");
    setAmount(next ? String(next.remaining) : "");
  }

  function chooseDue(id: string) {
    setDueId(id);
    const next = dues.find((item) => item.id === id);
    if (next) setAmount(String(next.remaining));
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError("");
    const amountKobo = nairaToKobo(amount);
    if (!group || !member) return setError("Choose a circle and a member.");
    if (amountKobo === null) return setError("Enter an amount greater than zero.");
    if (due && amountKobo > Math.round(due.remaining * 100)) {
      return setError(`That’s more than the ${money(due.remaining)} still owed for ${formatDate(due.dueDate)}.`);
    }
    if (date > today) return setError("The payment date can’t be in the future.");
    setSaving(true);
    try {
      await recordContribution({
        groupId: group.group.id,
        memberId: member.id,
        dueId: due?.id,
        amountKobo,
        paymentMethod: method,
        reference: reference.trim() || undefined,
        notes: notes.trim() || undefined,
        date,
      }, idempotencyKey);
      onRecorded(`${money(amountKobo / 100)} from ${member.user.fullName} recorded for ${group.group.name}.`);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "The payment couldn’t be recorded.");
      setSaving(false);
    }
  }

  return (
    <div className={styles.modalBackdrop} onMouseDown={(event) => { if (event.target === event.currentTarget && !saving) onClose(); }}>
      <section aria-labelledby="record-payment-title" aria-modal="true" className={styles.modal} role="dialog">
        <header className={styles.modalHeader}>
          <div><span className={styles.modalEyebrow}>Contributions</span><h2 id="record-payment-title">Record a payment</h2><p>Log money a member has paid. It counts towards their dues straight away.</p></div>
          <button aria-label="Close" disabled={saving} onClick={onClose} type="button"><FiX aria-hidden="true" /></button>
        </header>
        <form className={styles.recordForm} noValidate onSubmit={(event) => void submit(event)}>
          <div className={styles.formGrid}>
            <label><span>Circle <b>*</b></span>
              <select onChange={(event) => chooseGroup(event.currentTarget.value)} value={groupId}>
                {groups.map((data) => <option key={data.group.id} value={data.group.id}>{data.group.name}</option>)}
              </select>
            </label>
            <label><span>Member <b>*</b></span>
              <select autoFocus={!initialMember} onChange={(event) => chooseMember(event.currentTarget.value)} value={membershipId}>
                <option value="">Choose a member</option>
                {members.map((item) => <option key={item.id} value={item.id}>{item.user.fullName}</option>)}
              </select>
            </label>
            <label className={styles.wide}><span>Pays for</span>
              <select disabled={!member} onChange={(event) => chooseDue(event.currentTarget.value)} value={dueId}>
                {dues.map((item) => <option key={item.id} value={item.id}>{`Due ${formatDate(item.dueDate)} · ${money(item.remaining)} left${item.overdue ? " · overdue" : hasFallenDue(item, today) ? "" : " · upcoming"}`}</option>)}
                <option value="">{dues.length ? "Not for a specific due" : member ? "Nothing owed: record as a general payment" : "Choose a member first"}</option>
              </select>
            </label>
            <label><span>Amount (₦) <b>*</b></span>
              <input autoFocus={Boolean(initialMember)} inputMode="decimal" onChange={(event) => setAmount(event.currentTarget.value)} placeholder="0" value={amount} />
            </label>
            <label><span>Method <b>*</b></span>
              <select onChange={(event) => setMethod(event.currentTarget.value as PaymentMethod)} value={method}>
                {paymentMethodOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
              </select>
            </label>
            <label><span>Date paid</span>
              <input max={today} onChange={(event) => setDate(event.currentTarget.value)} type="date" value={date} />
            </label>
            <label><span>Reference <small>(optional)</small></span>
              <input maxLength={160} onChange={(event) => setReference(event.currentTarget.value)} placeholder={method === "bank_transfer" ? "Transfer reference" : "Receipt number"} value={reference} />
            </label>
            <label className={styles.wide}><span>Note <small>(optional)</small></span>
              <input maxLength={500} onChange={(event) => setNotes(event.currentTarget.value)} placeholder="e.g. Paid at the Saturday meeting" value={notes} />
            </label>
          </div>
          {error && <p className={styles.formError} role="alert">{error}</p>}
          <p className={styles.modalNote}><FiInfo aria-hidden="true" />The member will see this payment on their My Membership page.</p>
          <div className={styles.modalActions}>
            <button className={styles.cancelButton} disabled={saving} onClick={onClose} type="button">Cancel</button>
            <button className={styles.primaryButton} disabled={saving || !member} type="submit">{saving ? "Recording…" : "Record payment"}</button>
          </div>
        </form>
      </section>
    </div>
  );
}
