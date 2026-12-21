import type { Metadata } from "next";
import MyMembership from "./my-membership";

export const metadata: Metadata = {
  title: "My Membership | AjoFlow",
  description: "Your contributions, payout position, and receipts in a group you joined.",
};

export default function MyMembershipPage() {
  return <MyMembership />;
}
