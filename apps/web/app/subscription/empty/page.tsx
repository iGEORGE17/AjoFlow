import type { Metadata } from "next";
import Subscription from "../subscription";

export const metadata: Metadata = { title: "Empty billing history | AjoFlow" };

export default function EmptySubscriptionPage() {
  return <Subscription />;
}
