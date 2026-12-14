import type { Metadata } from "next";
import Members from "./members";

export const metadata: Metadata = {
  title: "Members | AjoFlow",
  description: "Invite contributors or add members to your AjoFlow directory.",
};

export default function MembersPage() {
  return <Members />;
}
