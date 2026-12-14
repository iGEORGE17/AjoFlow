import type { Metadata } from "next";
import Transactions from "./transactions";

export const metadata: Metadata = {
  title: "Transactions | AjoFlow",
  description: "Review the contribution and payout audit trail for your groups.",
};

export default function TransactionsPage() {
  return <Transactions />;
}
