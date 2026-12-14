import type { Metadata } from "next";
import Subscription from "./subscription";

export const metadata: Metadata = {
  title: "Subscription & Billing | AjoFlow",
  description: "Manage your AjoFlow plan and review billing history.",
};

export default function SubscriptionPage() {
  return <Subscription />;
}
