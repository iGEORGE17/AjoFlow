import type { Metadata } from "next";
import Dashboard from "./dashboard";

export const metadata: Metadata = {
  title: "Organizer overview | AjoFlow",
  description: "Review your groups, collections, and upcoming payouts.",
};

export default function DashboardPage() {
  return <Dashboard />;
}
