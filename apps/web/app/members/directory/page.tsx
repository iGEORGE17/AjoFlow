import type { Metadata } from "next";
import Members from "../members";

export const metadata: Metadata = {
  title: "Member Directory | AjoFlow",
  description: "Browse members, review contribution status, and manage group invitations.",
};

export default function MemberDirectoryPage() {
  return <Members />;
}
