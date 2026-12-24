"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import Link from "next/link";
import {
  FiArrowUpRight,
  FiCheckCircle,
  FiChevronDown,
  FiClock,
  FiCreditCard,
  FiDollarSign,
  FiHelpCircle,
  FiInbox,
  FiLayers,
  FiMail,
  FiMessageCircle,
  FiMessageSquare,
  FiRepeat,
  FiSearch,
  FiSend,
} from "react-icons/fi";
import WorkspaceShell from "../workspace-shell";
import styles from "./help-support.module.css";
import {
  createTicket,
  loadMyTickets,
  loadSupportContact,
  statusLabels,
  supportTopics,
  whatsappLink,
  type SupportStatus,
  type SupportTicketSummary,
  type SupportTopic,
} from "../../lib/support";
import { formatNotificationTime } from "../../lib/notifications";

const guides = [
  {
    title: "Recording payments",
    description: "Record a transfer or cash payment against a member’s due, or reverse one recorded by mistake.",
    href: "/contributions",
    keywords: "contribution payment bank transfer cash due reverse partial",
    icon: <FiDollarSign aria-hidden="true" />,
  },
  {
    title: "Payout rotations",
    description: "Set the order members receive the pot, then record each payout when it’s sent.",
    href: "/payouts",
    keywords: "payout rotation schedule position record",
    icon: <FiRepeat aria-hidden="true" />,
  },
  {
    title: "Managing a circle",
    description: "Edit details and the plan, pause or reopen, and remove members.",
    href: "/groups?tab=organizing",
    keywords: "circle group pause reopen archive member remove plan amount",
    icon: <FiLayers aria-hidden="true" />,
  },
  {
    title: "Plans & billing",
    description: "See your plan’s limits and usage, and upgrade through Paystack.",
    href: "/subscription",
    keywords: "plan subscription billing paystack upgrade limit",
    icon: <FiCreditCard aria-hidden="true" />,
  },
];

const faqs = [
  {
    question: "Does AjoFlow hold my circle’s money?",
    answer: "No. Members pay the organizer directly, by bank transfer or cash, and the organizer records each payment in AjoFlow. The only money AjoFlow takes is for a paid plan, through Paystack.",
    keywords: "money wallet funds transfer cash hold",
  },
  {
    question: "How do members know where to pay?",
    answer: "Add your settlement bank account in Settings, under Business Profile. Members then see it on their My Membership page under How to pay, with a button to copy the account number.",
    keywords: "bank account settlement pay transfer members",
  },
  {
    question: "When are dues created?",
    answer: "Each period of a circle’s contribution plan gets its own due for every member, created up to a week before it falls due. A due counts as overdue once its due date and grace period have passed. Dues that haven’t fallen due yet show as Upcoming and aren’t counted as owed.",
    keywords: "dues period monthly weekly overdue grace upcoming",
  },
  {
    question: "Can I record a partial payment?",
    answer: "Yes. Use Record payment on Contributions and enter the amount received, up to what’s still owed on that due. The due shows as part paid until the rest comes in.",
    keywords: "partial payment balance part paid",
  },
  {
    question: "I recorded a payment by mistake. Can I undo it?",
    answer: "An owner or admin can reverse it from the Recorded payments table on Contributions. It stays in the history, marked reversed, and stops counting towards the member’s dues.",
    keywords: "reverse mistake undo payment wrong",
  },
  {
    question: "How do I set up or change payouts?",
    answer: "On Payouts, use Set up rotation to put members in order and pick the first date and how often. Record payout once you’ve paid someone; use Edit to change a date, amount or position, or to cancel a payout.",
    keywords: "payout position rotation schedule change edit cancel",
  },
  {
    question: "What happens when I pause a circle?",
    answer: "Anything already due is still owed, and dues that haven’t fallen due are let go. While paused, no new dues are created. When you reopen it, members aren’t charged for the periods it was paused.",
    keywords: "pause reopen circle status",
  },
  {
    question: "What happens when someone leaves?",
    answer: "Remove them from Manage circle. What they already owe stays owed; their upcoming dues and any payout slot they haven’t received are cancelled. They can rejoin later with the invitation code, and owe from the day they rejoin.",
    keywords: "remove member leave rejoin",
  },
  {
    question: "Does a member who joins late owe for earlier months?",
    answer: "No. Someone who joins a running circle owes from the day they join. Members already in the circle when its plan was set up owe from the plan’s start.",
    keywords: "join late new member earlier months",
  },
  {
    question: "Can my staff help run circles?",
    answer: "Yes. In Settings, under Staff Management, add them by the email or phone they sign in with. Staff can record payments and run circles; admins can also manage staff and archive circles; viewers can look but not change anything.",
    keywords: "staff admin viewer team access role",
  },
  {
    question: "What changes when I upgrade my plan?",
    answer: "Plans differ in how many circles can run at once and how many members each can have. Paid plans are bought a month at a time through Paystack; there’s no automatic renewal. When a plan ends you’re back on Starter, and circles already running carry on.",
    keywords: "upgrade plan starter professional business subscription limit paystack",
  },
  {
    question: "Can I export reports?",
    answer: "Open Reports, choose a report and period, then Export CSV, or Print / PDF to save it as a PDF.",
    keywords: "reports export csv pdf print",
  },
  {
    question: "How do I turn off some notifications?",
    answer: "In Settings, under Notification Preferences, switch off payments, dues, payouts or new members. They stop appearing in Notifications and the bell count.",
    keywords: "notifications mute turn off bell",
  },
];

const statusIcon = (status: SupportStatus) =>
  status === "resolved" ? <FiCheckCircle aria-hidden="true" /> : status === "answered" ? <FiMessageSquare aria-hidden="true" /> : <FiClock aria-hidden="true" />;

function HelpSupport() {
  const [query, setQuery] = useState("");
  const [topic, setTopic] = useState<SupportTopic>("contributions");
  const [message, setMessage] = useState("");
  const [sending, setSending] = useState(false);
  const [feedback, setFeedback] = useState<{ tone: "success" | "error"; text: string } | null>(null);
  const [contact, setContact] = useState<{ email: string | null; whatsapp: string | null; isSupportTeam: boolean } | null>(null);
  const [tickets, setTickets] = useState<SupportTicketSummary[] | null>(null);
  const [now, setNow] = useState(() => new Date());
  const normalizedQuery = query.trim().toLocaleLowerCase();

  useEffect(() => {
    loadSupportContact().then(setContact).catch(() => setContact({ email: null, whatsapp: null, isSupportTeam: false }));
    loadMyTickets()
      .then((list) => {
        setTickets(list);
        setNow(new Date());
      })
      .catch(() => setTickets([]));
  }, []);

  const visibleGuides = useMemo(() => guides.filter((item) =>
    `${item.title} ${item.description} ${item.keywords}`.toLocaleLowerCase().includes(normalizedQuery),
  ), [normalizedQuery]);
  const visibleFaqs = useMemo(() => faqs.filter((item) =>
    `${item.question} ${item.answer} ${item.keywords}`.toLocaleLowerCase().includes(normalizedQuery),
  ), [normalizedQuery]);

  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFeedback(null);
    const text = message.trim();
    if (text.length < 10) {
      setFeedback({ tone: "error", text: "Tell us a little more: at least 10 characters." });
      return;
    }
    setSending(true);
    try {
      const ticket = await createTicket(topic, text);
      setMessage("");
      setFeedback({ tone: "success", text: `Request ${ticket.reference} sent. We’ll reply here, and you’ll see it in Notifications.` });
      setTickets(await loadMyTickets());
      setNow(new Date());
    } catch (error) {
      setFeedback({ tone: "error", text: error instanceof Error ? error.message : "Your request couldn’t be sent." });
    } finally {
      setSending(false);
    }
  }

  const hasChannels = Boolean(contact?.email || contact?.whatsapp);

  return (
    <WorkspaceShell activeSection="Help & support">
      <div className={styles.helpPage}>
        <section className={styles.hero} aria-labelledby="help-title">
          <div className={styles.heroCopy}>
            <span className={styles.heroEyebrow}><FiHelpCircle aria-hidden="true" /> AjoFlow help centre</span>
            <h1 id="help-title">Help &amp; Support</h1>
            <p>Answers about running your circles, and a direct line to the AjoFlow team.</p>
          </div>
          <div className={styles.heroSearch}>
            <FiSearch aria-hidden="true" />
            <input aria-label="Search help" onChange={(event) => setQuery(event.currentTarget.value)} placeholder="Search payments, payouts, pausing, plans..." type="search" value={query} />
            {query && <button aria-label="Clear search" onClick={() => setQuery("")} type="button">×</button>}
          </div>
        </section>

        {contact?.isSupportTeam && <Link className={styles.inboxBanner} href="/help/inbox"><FiInbox aria-hidden="true" /><span><strong>Support inbox</strong><small>You’re on the AjoFlow support team. Read and answer everyone’s requests.</small></span><FiArrowUpRight aria-hidden="true" /></Link>}

        <section aria-label="Guides" className={styles.topicGrid}>
          {visibleGuides.map((item) => (
            <Link className={styles.topicCard} href={item.href} key={item.title}>
              <span className={styles.topicIcon}>{item.icon}</span>
              <span className={styles.topicTitle}>{item.title}<FiArrowUpRight aria-hidden="true" /></span>
              <span className={styles.topicDescription}>{item.description}</span>
            </Link>
          ))}
          {!visibleGuides.length && <p className={styles.noTopics}>No guides match “{query}”. The questions below may still help.</p>}
        </section>

        <div className={styles.contentGrid}>
          <section className={styles.faqCard} aria-labelledby="faq-title">
            <header className={styles.sectionHeader}>
              <span className={styles.sectionIcon}><FiHelpCircle aria-hidden="true" /></span>
              <div><h2 id="faq-title">Frequently Asked Questions</h2><p>How AjoFlow handles dues, payments, payouts and plans.</p></div>
            </header>
            <div className={styles.faqList}>
              {visibleFaqs.map((item, index) => (
                <details className={styles.faqItem} key={item.question} open={index === 0 && !normalizedQuery}>
                  <summary>{item.question}<FiChevronDown aria-hidden="true" /></summary>
                  <p>{item.answer}</p>
                </details>
              ))}
              {!visibleFaqs.length && <div className={styles.faqEmpty}><FiSearch aria-hidden="true" /><strong>No answers found</strong><span>Try payments, payouts, pausing or plans, or ask us below.</span></div>}
            </div>
          </section>

          <div className={styles.supportColumn}>
            <section className={styles.contactCard} aria-labelledby="contact-title">
              <header className={styles.sectionHeader}>
                <span className={styles.sectionIcon}><FiMessageCircle aria-hidden="true" /></span>
                <div><h2 id="contact-title">Contact Support</h2><p>Ask the AjoFlow team. Replies come back here.</p></div>
              </header>
              {hasChannels && <div className={styles.contactOptions}>
                {contact?.whatsapp && <a className={styles.contactOption} href={whatsappLink(contact.whatsapp)} rel="noreferrer" target="_blank">
                  <span className={`${styles.contactIcon} ${styles.whatsappIcon}`}><FiMessageCircle aria-hidden="true" /></span>
                  <span><small>WhatsApp</small><strong>{contact.whatsapp}</strong></span>
                  <FiArrowUpRight aria-hidden="true" />
                </a>}
                {contact?.email && <a className={styles.contactOption} href={`mailto:${contact.email}`}>
                  <span className={`${styles.contactIcon} ${styles.emailIcon}`}><FiMail aria-hidden="true" /></span>
                  <span><small>Email</small><strong>{contact.email}</strong></span>
                  <FiArrowUpRight aria-hidden="true" />
                </a>}
              </div>}

              <form className={`${styles.requestForm} ${hasChannels ? "" : styles.requestFormFirst}`} noValidate onSubmit={(event) => void send(event)}>
                <h3>Send a support request</h3>
                <label><span>Topic</span><select onChange={(event) => setTopic(event.currentTarget.value as SupportTopic)} value={topic}>{supportTopics.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}</select></label>
                <label><span>What do you need help with?</span><textarea maxLength={4000} onChange={(event) => { setMessage(event.currentTarget.value); setFeedback(null); }} placeholder="Tell us which circle or payment it’s about, and what you expected to happen." rows={4} value={message} /></label>
                <button className={styles.sendButton} disabled={sending} type="submit"><FiSend aria-hidden="true" />{sending ? "Sending…" : "Send Support Request"}</button>
                {feedback && <p className={feedback.tone === "success" ? styles.requestFeedback : styles.requestError} role={feedback.tone === "success" ? "status" : "alert"}>{feedback.tone === "success" && <FiCheckCircle aria-hidden="true" />}<span>{feedback.text}</span></p>}
                <p className={styles.formNote}>The first line becomes the request’s title.</p>
              </form>
            </section>

            <section className={styles.ticketCard} aria-labelledby="tickets-title">
              <header><div><h2 id="tickets-title">Your Requests</h2><p>Requests you’ve sent and their replies.</p></div>{tickets && <span className={styles.ticketCount}>{tickets.length} request{tickets.length === 1 ? "" : "s"}</span>}</header>
              {!tickets ? <p className={styles.ticketNote}>Loading…</p>
                : tickets.length === 0 ? <p className={styles.ticketNote}>You haven’t sent any requests yet.</p>
                  : tickets.slice(0, 8).map((ticket) => (
                    <Link className={styles.ticketRow} href={`/help/request?id=${encodeURIComponent(ticket.id)}`} key={ticket.id}>
                      <span className={styles.ticketIcon}><FiMessageSquare aria-hidden="true" /></span>
                      <span className={styles.ticketCopy}><strong>{ticket.reference} · {ticket.subject}</strong><small>{ticket.topicLabel} · updated {formatNotificationTime(ticket.lastMessageAt, now).toLowerCase()}</small></span>
                      <span className={`${styles.statusBadge} ${styles[`status_${ticket.status}`] ?? ""}`}>{statusIcon(ticket.status)}{statusLabels[ticket.status]}</span>
                    </Link>
                  ))}
            </section>
          </div>
        </div>
      </div>
    </WorkspaceShell>
  );
}

export default HelpSupport;
