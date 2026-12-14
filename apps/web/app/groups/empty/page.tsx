import type { Metadata } from "next";
import MyGroups from "../my-groups";

export const metadata: Metadata = {
  title: "My Groups | AjoFlow",
  description: "Manage your AjoFlow savings groups.",
};

export default function EmptyGroupsPage() {
  return <MyGroups />;
}
