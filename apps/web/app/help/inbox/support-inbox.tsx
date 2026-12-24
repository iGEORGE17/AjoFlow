"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { FiArrowLeft } from "react-icons/fi";
import WorkspaceShell from "../../workspace-shell";
import styles from "../support.module.css";
import { formatNotificationTime } from "../../../lib/notifications";
import { loadInbox, statusLabels, type SupportStatus, type SupportTicketSummary } from "../../../lib/support";

const filters: Array<{ value: SupportStatus | "all"; label: string }> = [
  { value: "open", label: "Waiting" },
  { value: "answered", label: "Replied" },
  { value: "resolved", label: "Resolved" },
  { value: "all", label: "All" },
];

export default function SupportInbox() {
  const [filter, setFilter] = useState<SupportStatus | "all">("open");
  const [tickets, setTickets] = useState<SupportTicketSummary[] | null>(null);
  const [error, setError] = useState("");
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    let cancelled = false;
    loadInbox(filter)
      .then((list) => {
        if (cancelled) return;
        setTickets(list);
        setNow(new Date());
        setError("");
      })
      .catch((caught: unknown) => {
        if (!cancelled) setError(caught instanceof Error ? caught.message : "The inbox couldn’t be loaded.");
      });
    return () => {
      cancelled = true;
    };
  }, [filter]);

  return (
    <WorkspaceShell activeSection="Help & support" breadcrumbDetail="Support inbox">
      <div className={styles.page}>
        <Link className={styles.backLink} href="/help"><FiArrowLeft aria-hidden="true" />Back to Help &amp; support</Link>
        <header className={styles.heading}><div><h1 className={styles.title}>Support inbox</h1><p className={styles.muted}>Requests from everyone using AjoFlow. Newest activity first.</p></div></header>
        {error ? <section className={styles.card} role="alert"><p className={styles.formError}>{error}</p></section> : <>
          <div className={styles.tabs} role="group" aria-label="Filter requests">
            {filters.map((item) => <button aria-pressed={filter === item.value} className={filter === item.value ? styles.tabActive : ""} key={item.value} onClick={() => { setTickets(null); setFilter(item.value); }} type="button">{item.label}</button>)}
          </div>
          <section className={styles.tableCard} aria-label="Support requests">
            {!tickets ? <p className={styles.muted}>Loading…</p>
              : tickets.length === 0 ? <p className={styles.empty}>Nothing here. {filter === "open" ? "Every request has a reply." : ""}</p>
                : <div className={styles.tableScroll}><table className={styles.table}>
                  <thead><tr><th scope="col">Request</th><th scope="col">From</th><th scope="col">Topic</th><th scope="col">Status</th><th scope="col">Last activity</th><th className={styles.numeric} scope="col">Messages</th></tr></thead>
                  <tbody>{tickets.map((ticket) => <tr key={ticket.id}>
                    <td><Link className={styles.rowLink} href={`/help/request?id=${encodeURIComponent(ticket.id)}`}><strong>{ticket.subject}</strong><small>{ticket.reference}</small></Link></td>
                    <td>{ticket.requester}<small>{ticket.requesterEmail ?? ""}</small></td>
                    <td>{ticket.topicLabel}</td>
                    <td><span className={`${styles.statusBadge} ${styles[`status_${ticket.status}`] ?? ""}`}>{statusLabels[ticket.status]}</span></td>
                    <td>{formatNotificationTime(ticket.lastMessageAt, now)}</td>
                    <td className={styles.numeric}>{ticket.messageCount}</td>
                  </tr>)}</tbody>
                </table></div>}
          </section>
        </>}
      </div>
    </WorkspaceShell>
  );
}
