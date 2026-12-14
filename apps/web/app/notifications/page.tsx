import type { Metadata } from "next";
import Notifications from "./notifications";

export const metadata: Metadata = {
  title: "Notifications | AjoFlow",
  description: "Review contribution, payout, member, and system updates.",
};

export default function NotificationsPage() {
  return <Notifications />;
}
