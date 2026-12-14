import type { Metadata } from "next";
import Transactions from "../transactions";

export const metadata: Metadata = { title: "Empty transactions | AjoFlow" };

export default function EmptyTransactionsPage() {
  return <Transactions />;
}
