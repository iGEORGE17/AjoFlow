import type { Metadata } from "next";
import Settings from "./settings";

export const metadata: Metadata = {
  title: "Settings | AjoFlow",
  description: "Manage your AjoFlow business profile, staff, notifications, and security.",
};

export default function SettingsPage() {
  return <Settings />;
}
