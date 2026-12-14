import type { Metadata } from "next";
import HelpSupport from "./help-support";

export const metadata: Metadata = {
  title: "Help & Support | AjoFlow",
  description: "Browse AjoFlow guides, common answers, and organizer support options.",
};

export default function HelpPage() {
  return <HelpSupport />;
}
