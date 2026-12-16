"use client";

import { useMemo, useState, type FormEvent } from "react";
import Link from "next/link";
import {
  FiArrowUpRight,
  FiBarChart2,
  FiBell,
  FiCheckCircle,
  FiChevronDown,
  FiCreditCard,
  FiDollarSign,
  FiFileText,
  FiHelpCircle,
  FiMail,
  FiMessageCircle,
  FiRepeat,
  FiSearch,
  FiSend,
  FiUsers,
} from "react-icons/fi";
import WorkspaceShell from "../workspace-shell";
import styles from "./help-support.module.css";

const topics = [
  {
    title: "Recording payments",
    description: "Confirm a bank transfer or cash payment and issue a receipt.",
    href: "/contributions",
    keywords: "contribution payment bank transfer cash receipt",
    icon: <FiDollarSign aria-hidden="true" />,
  },
  {
    title: "Payout rotations",
    description: "Set member positions, review dates, and record completed payouts.",
    href: "/payouts",
    keywords: "payout rotation schedule beneficiary transfer",
    icon: <FiRepeat aria-hidden="true" />,
  },
  {
    title: "Member reminders",
    description: "Review due dates and manage reminders for your group.",
    href: "/notifications",
    keywords: "member reminder sms whatsapp due date",
    icon: <FiBell aria-hidden="true" />,
  },
  {
    title: "Reports & audits",
    description: "Review contribution summaries and export statements.",
    href: "/reports",
    keywords: "reports analytics audit pdf csv statement",
    icon: <FiBarChart2 aria-hidden="true" />,
  },
];

const faqs = [
  {
    question: "Does AjoFlow hold my group’s money?",
    answer: "No. AjoFlow does not hold group funds or provide wallets. Members pay the organizer directly by bank transfer or cash, and the organizer records each confirmed payment in AjoFlow.",
    keywords: "money wallet funds transfer cash",
  },
  {
    question: "How do members receive their receipts?",
    answer: "When you record a contribution, AjoFlow creates a numbered receipt. Members can view it in the member portal, and organizers can download or share it from the contribution record.",
    keywords: "receipt contribution download share pdf",
  },
  {
    question: "Can I record a partial payment?",
    answer: "Yes. Enter the amount received in Record Contribution. The remaining balance stays visible on the contribution record until it is paid.",
    keywords: "partial payment balance contribution",
  },
  {
    question: "How do I change a member’s payout position?",
    answer: "Open Payouts and review the rotation schedule for the group. Update a member’s position there before recording the completed transfer.",
    keywords: "payout position rotation schedule member",
  },
  {
    question: "Can I export member and contribution reports?",
    answer: "Open Reports to choose a report type and period, then export the available data as CSV or PDF.",
    keywords: "reports export member contribution csv pdf",
  },
  {
    question: "What changes when I upgrade my plan?",
    answer: "Your groups and transaction history stay with your workspace. The available group, member, reminder, and reporting limits depend on the plan you select.",
    keywords: "upgrade plan starter professional business subscription",
  },
];

const supportTopics = [
  "Contribution or receipt question",
  "Payout schedule help",
  "Subscription and billing",
  "Account and security",
  "Something else",
];

function HelpSupport() {
  const [query, setQuery] = useState("");
  const [topic, setTopic] = useState(supportTopics[0] ?? "Something else");
  const [message, setMessage] = useState("");
  const [requestPreview, setRequestPreview] = useState<{ topic: string; message: string } | null>(null);
  const normalizedQuery = query.trim().toLocaleLowerCase();

  const visibleTopics = useMemo(() => topics.filter((item) =>
    `${item.title} ${item.description} ${item.keywords}`.toLocaleLowerCase().includes(normalizedQuery),
  ), [normalizedQuery]);
  const visibleFaqs = useMemo(() => faqs.filter((item) =>
    `${item.question} ${item.answer} ${item.keywords}`.toLocaleLowerCase().includes(normalizedQuery),
  ), [normalizedQuery]);

  function prepareRequest(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmedMessage = message.trim();
    if (trimmedMessage.length < 10) return;
    setRequestPreview({ topic, message: trimmedMessage });
  }

  return (
    <WorkspaceShell activeSection="Help & support">
      <div className={styles.helpPage}>
        <section className={styles.hero} aria-labelledby="help-title">
          <div className={styles.heroCopy}>
            <span className={styles.heroEyebrow}><FiHelpCircle aria-hidden="true" /> AjoFlow help centre</span>
            <h1 id="help-title">Help &amp; Support</h1>
            <p>Guides, answers, and direct support for managing your Ajo and thrift groups.</p>
          </div>
          <div className={styles.heroSearch}>
            <FiSearch aria-hidden="true" />
            <input aria-label="Search help topics" onChange={(event) => setQuery(event.currentTarget.value)} placeholder="Search guides, payout rules, receipts..." type="search" value={query} />
            {query && <button aria-label="Clear search" onClick={() => setQuery("")} type="button">×</button>}
          </div>
        </section>

        <section aria-label="Help topics" className={styles.topicGrid}>
          {visibleTopics.map((item) => (
            <Link className={styles.topicCard} href={item.href} key={item.title}>
              <span className={styles.topicIcon}>{item.icon}</span>
              <span className={styles.topicTitle}>{item.title}<FiArrowUpRight aria-hidden="true" /></span>
              <span className={styles.topicDescription}>{item.description}</span>
            </Link>
          ))}
          {!visibleTopics.length && <p className={styles.noTopics}>No help guides match “{query}”. Try a different search.</p>}
        </section>

        <div className={styles.contentGrid}>
          <section className={styles.faqCard} aria-labelledby="faq-title">
            <header className={styles.sectionHeader}>
              <span className={styles.sectionIcon}><FiHelpCircle aria-hidden="true" /></span>
              <div><h2 id="faq-title">Frequently Asked Questions</h2><p>Quick answers to common organizer questions.</p></div>
            </header>
            <div className={styles.faqList}>
              {visibleFaqs.map((item, index) => (
                <details className={styles.faqItem} key={item.question} open={index === 0}>
                  <summary>{item.question}<FiChevronDown aria-hidden="true" /></summary>
                  <p>{item.answer}</p>
                </details>
              ))}
              {!visibleFaqs.length && <div className={styles.faqEmpty}><FiSearch aria-hidden="true" /><strong>No answers found</strong><span>Try searching for payments, payouts, members, or reports.</span></div>}
            </div>
          </section>

          <div className={styles.supportColumn}>
            <section className={styles.contactCard} aria-labelledby="contact-title">
              <header className={styles.sectionHeader}>
                <span className={styles.sectionIcon}><FiMessageCircle aria-hidden="true" /></span>
                <div><h2 id="contact-title">Contact Support</h2><p>Reach the AjoFlow support team.</p></div>
              </header>
              <div className={styles.contactOptions}>
                <a className={styles.contactOption} href="https://wa.me/2348002563569" rel="noreferrer" target="_blank">
                  <span className={`${styles.contactIcon} ${styles.whatsappIcon}`}><FiMessageCircle aria-hidden="true" /></span>
                  <span><small>WhatsApp</small><strong>+234 800 256 3569</strong></span>
                  <FiArrowUpRight aria-hidden="true" />
                </a>
                <a className={styles.contactOption} href="mailto:support@ajoflow.ng">
                  <span className={`${styles.contactIcon} ${styles.emailIcon}`}><FiMail aria-hidden="true" /></span>
                  <span><small>Email</small><strong>support@ajoflow.ng</strong></span>
                  <FiArrowUpRight aria-hidden="true" />
                </a>
              </div>

              <form className={styles.requestForm} onSubmit={prepareRequest}>
                <h3>Send a support request</h3>
                <label><span>Topic</span><select onChange={(event) => setTopic(event.currentTarget.value)} value={topic}>{supportTopics.map((item) => <option key={item}>{item}</option>)}</select></label>
                <label><span>Describe your issue</span><textarea minLength={10} onChange={(event) => { setMessage(event.currentTarget.value); setRequestPreview(null); }} placeholder="Tell us which group or transaction you need help with..." required rows={4} value={message} /></label>
                <button className={styles.sendButton} type="submit"><FiSend aria-hidden="true" />Send Support Request</button>
                {requestPreview && <p className={styles.requestFeedback} role="status"><FiCheckCircle aria-hidden="true" /><span><strong>Request prepared.</strong> This screen is a preview; no support ticket has been sent.</span></p>}
                <p className={styles.formNote}>For urgent help, contact us directly by WhatsApp or email.</p>
              </form>
            </section>

            <section className={styles.ticketCard} aria-labelledby="tickets-title">
              <header><div><h2 id="tickets-title">Recent Support Tickets</h2><p>Updates from your recent requests.</p></div><span className={styles.ticketCount}>1 ticket</span></header>
              <article className={styles.ticketRow}>
                <span className={styles.ticketIcon}><FiUsers aria-hidden="true" /></span>
                <span className={styles.ticketCopy}><strong>#SUP-204 · Bulk member CSV import</strong><small>Updated Dec 10, 2026</small></span>
                <span className={styles.resolvedBadge}><FiCheckCircle aria-hidden="true" />Resolved</span>
              </article>
              <p className={styles.ticketNote}><FiFileText aria-hidden="true" />Ticket list uses sample workspace data.</p>
            </section>
          </div>
        </div>
      </div>
    </WorkspaceShell>
  );
}

export default HelpSupport;
