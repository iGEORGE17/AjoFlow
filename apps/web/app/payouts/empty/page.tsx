import type { Metadata } from "next";
import Payouts from "../payouts";

export const metadata: Metadata = { title: "Empty payouts | AjoFlow" };

export default function EmptyPayoutsPage() {
  return <Payouts />;
}
