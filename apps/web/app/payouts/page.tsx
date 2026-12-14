import type { Metadata } from "next";
import Payouts from "./payouts";

export const metadata: Metadata = {
  title: "Payouts | AjoFlow",
  description: "Track payout schedules and organizer-recorded member disbursements.",
};

export default function PayoutsPage() {
  return <Payouts />;
}
