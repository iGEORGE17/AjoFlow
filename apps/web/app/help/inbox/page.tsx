import type { Metadata } from "next";
import SupportInbox from "./support-inbox";

export const metadata: Metadata = {
  title: "Support inbox | AjoFlow",
  description: "Support requests from everyone using AjoFlow.",
};

export default function SupportInboxPage() {
  return <SupportInbox />;
}
