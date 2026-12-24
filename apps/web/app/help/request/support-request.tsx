"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { FiArrowLeft, FiCheckCircle, FiSend } from "react-icons/fi";
import WorkspaceShell from "../../workspace-shell";
import styles from "../support.module.css";
import { loadTicket, replyToTicket, resolveTicket, statusLabels, type SupportTicket } from "../../../lib/support";

const dateTime = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });

export default function SupportRequest() {
  const [ticket, setTicket] = useState<SupportTicket | null>(null);
  const [loadError, setLoadError] = useState("");
  const [reply, setReply] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const id = new URLSearchParams(window.location.search).get("id");
    if (!id) {
      setLoadError("No request was chosen. Open one from Help & support.");
      return;
    }
    try {
      setTicket(await loadTicket(id));
    } catch (caught) {
      setLoadError(caught instanceof Error ? caught.message : "This request couldn’t be loaded.");
    }
  }, []);

  useEffect(() => {
    // Loading on mount; the state updates happen after the request resolves.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  async function send(event: FormEvent) {
    event.preventDefault();
    if (!ticket) return;
    if (reply.trim().length < 2) return setError("Write a reply first.");
    setBusy(true);
    setError("");
    try {
      setTicket(await replyToTicket(ticket.id, reply.trim()));
      setReply("");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Your reply couldn’t be sent.");
    } finally {
      setBusy(false);
    }
  }

  async function resolve() {
    if (!ticket) return;
    setBusy(true);
    setError("");
    try {
      setTicket(await resolveTicket(ticket.id));
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "The request couldn’t be resolved.");
    } finally {
      setBusy(false);
    }
  }

  const back = ticket?.viewerIsSupport ? { href: "/help/inbox", label: "Back to support inbox" } : { href: "/help", label: "Back to Help & support" };

  return (
    <WorkspaceShell activeSection="Help & support" breadcrumbDetail={ticket?.reference ?? "Request"}>
      <div className={styles.page}>
        <Link className={styles.backLink} href={back.href}><FiArrowLeft aria-hidden="true" />{back.label}</Link>
        {loadError ? <section className={styles.card} role="alert"><h1 className={styles.title}>Couldn’t open this request</h1><p className={styles.muted}>{loadError}</p></section>
          : !ticket ? <p className={styles.muted} role="status">Loading…</p>
            : <>
              <header className={styles.heading}>
                <div>
                  <div className={styles.titleRow}><h1 className={styles.title}>{ticket.subject}</h1><span className={`${styles.statusBadge} ${styles[`status_${ticket.status}`] ?? ""}`}>{statusLabels[ticket.status]}</span></div>
                  <p className={styles.muted}>{ticket.reference} · {ticket.topicLabel} · opened {dateTime.format(new Date(ticket.createdAt))}{ticket.viewerIsSupport ? ` · from ${ticket.user.fullName}${ticket.user.email ? ` (${ticket.user.email})` : ticket.user.phone ? ` (${ticket.user.phone})` : ""}` : ""}</p>
                </div>
                {ticket.status !== "resolved" && <button className={styles.secondaryButton} disabled={busy} onClick={() => void resolve()} type="button"><FiCheckCircle aria-hidden="true" />Mark resolved</button>}
              </header>

              <ol aria-label="Messages" className={styles.thread}>
                {ticket.messages.map((item) => (
                  <li className={`${styles.message} ${item.fromSupport ? styles.fromSupport : ""}`} key={item.id}>
                    <div className={styles.messageMeta}><strong>{item.authorName}</strong><time dateTime={item.createdAt}>{dateTime.format(new Date(item.createdAt))}</time></div>
                    <p>{item.body}</p>
                  </li>
                ))}
              </ol>

              <form className={styles.card} noValidate onSubmit={(event) => void send(event)}>
                <label className={styles.replyField}>
                  <span>{ticket.viewerIsSupport ? `Reply to ${ticket.user.fullName}` : ticket.status === "resolved" ? "Need more help? Replying reopens this request." : "Add a reply"}</span>
                  <textarea maxLength={4000} onChange={(event) => setReply(event.currentTarget.value)} rows={4} value={reply} />
                </label>
                {error && <p className={styles.formError} role="alert">{error}</p>}
                <div className={styles.actions}>
                  {ticket.viewerIsSupport && <small className={styles.muted}>Signed as AjoFlow Support. They’ll see it in Notifications.</small>}
                  <button className={styles.primaryButton} disabled={busy} type="submit"><FiSend aria-hidden="true" />{busy ? "Sending…" : "Send reply"}</button>
                </div>
              </form>
            </>}
      </div>
    </WorkspaceShell>
  );
}
