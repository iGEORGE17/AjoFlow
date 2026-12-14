import type { Metadata } from "next";
import Reports from "./reports";

export const metadata: Metadata = {
  title: "Reports & Analytics | AjoFlow",
  description: "Review contribution, payout, outstanding balance, and group performance reports.",
};

export default function ReportsPage() {
  return <Reports />;
}
