import type { Metadata } from "next";
import GroupMemberDirectory from "../group-member-directory";

export const metadata: Metadata = {
  title: "Member Directory | AjoFlow",
  description: "Browse members, review contribution status, and manage group invitations.",
};

export default function MemberDirectoryPage() {
  return <GroupMemberDirectory />;
}
