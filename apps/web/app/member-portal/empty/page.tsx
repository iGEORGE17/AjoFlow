import type { Metadata } from "next";
import MemberPortal from "../member-portal";

export const metadata: Metadata = { title: "Empty member portal | AjoFlow" };

export default function EmptyMemberPortalPage() {
  return <MemberPortal />;
}
