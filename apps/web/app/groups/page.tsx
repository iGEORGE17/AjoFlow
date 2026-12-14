import type { Metadata } from "next";
import MyGroups from "./my-groups";

export const metadata: Metadata = {
  title: "My Groups | AjoFlow",
  description: "Manage Ajo, Esusu, and cooperative savings groups.",
};

export default function MyGroupsPage() {
  return <MyGroups />;
}
