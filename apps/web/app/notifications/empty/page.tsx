import type { Metadata } from "next";
import Notifications from "../notifications";

export const metadata: Metadata = { title: "Empty notifications | AjoFlow" };

export default function EmptyNotificationsPage() {
  return <Notifications initialEmpty />;
}
