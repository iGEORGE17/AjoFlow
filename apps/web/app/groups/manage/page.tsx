import type { Metadata } from "next";
import GroupManage from "./group-manage";

export const metadata: Metadata = {
  title: "Manage circle | AjoFlow",
  description: "Edit a circle's details and plan, change its status, and manage its members.",
};

export default function GroupManagePage() {
  return <GroupManage />;
}
