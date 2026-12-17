import type { Metadata } from "next";
import CreateGroup from "./create-group";

export const metadata: Metadata = {
  title: "Organizer setup | AjoFlow",
  description: "Set up your organizer workspace, create a contribution group, and invite its members.",
};

export default function CreateGroupPage() {
  return <CreateGroup />;
}
