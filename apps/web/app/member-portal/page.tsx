import type { Metadata } from "next";
import MemberPortal from "./member-portal";

export const metadata: Metadata = {
  title: "Member Portal | AjoFlow",
  description: "View savings groups, contributions, payout position, and receipts.",
};

export default function MemberPortalPage() {
  return <MemberPortal />;
}
