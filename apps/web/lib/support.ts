import { apiSend } from "./money-actions";
import { apiGet } from "./workspace-data";

// Support requests from Help & support, and the support team's inbox.

export type SupportTopic = "contributions" | "payouts" | "billing" | "account" | "other";
export type SupportStatus = "open" | "answered" | "resolved";

export const supportTopics: Array<{ value: SupportTopic; label: string }> = [
  { value: "contributions", label: "Contributions or dues" },
  { value: "payouts", label: "Payouts" },
  { value: "billing", label: "Plans and billing" },
  { value: "account", label: "Account and security" },
  { value: "other", label: "Something else" },
];

export const statusLabels: Record<SupportStatus, string> = {
  open: "Waiting for support",
  answered: "Support replied",
  resolved: "Resolved",
};

export type SupportTicketSummary = {
  id: string;
  reference: string;
  topic: SupportTopic;
  topicLabel: string;
  subject: string;
  status: SupportStatus;
  lastMessageAt: string;
  createdAt: string;
  requester: string;
  requesterEmail: string | null;
  messageCount: number;
  replies: number;
};

export type SupportTicket = {
  id: string;
  reference: string;
  topic: SupportTopic;
  topicLabel: string;
  subject: string;
  status: SupportStatus;
  createdAt: string;
  viewerIsSupport: boolean;
  user: { id: string; fullName: string; email: string | null; phone: string | null };
  messages: Array<{ id: string; body: string; fromSupport: boolean; createdAt: string; authorName: string }>;
};

export const loadSupportContact = () =>
  apiGet<{ email: string | null; whatsapp: string | null; isSupportTeam: boolean }>("support/contact");
export const loadMyTickets = () => apiGet<SupportTicketSummary[]>("support/tickets");
export const loadInbox = (status: SupportStatus | "all") => apiGet<SupportTicketSummary[]>(`support/inbox?status=${status}`);
export const loadTicket = (id: string) => apiGet<SupportTicket>(`support/tickets/${encodeURIComponent(id)}`);
export const createTicket = (topic: SupportTopic, message: string) => apiSend<SupportTicket>("support/tickets", "POST", { topic, message });
export const replyToTicket = (id: string, body: string) => apiSend<SupportTicket>(`support/tickets/${encodeURIComponent(id)}/messages`, "POST", { body });
export const resolveTicket = (id: string) => apiSend<SupportTicket>(`support/tickets/${encodeURIComponent(id)}/resolve`, "POST", {});

/** A WhatsApp chat link for a number like "+234 800 000 0000". */
export const whatsappLink = (number: string) => `https://wa.me/${number.replace(/[^0-9]/g, "")}`;
