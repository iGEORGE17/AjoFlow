import type { Metadata } from "next";
import Dashboard from "../dashboard";

export const metadata: Metadata = { title: "Empty organizer overview | AjoFlow" };

export default function EmptyDashboardPage() {
  return <Dashboard />;
}
