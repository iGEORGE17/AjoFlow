import type { Metadata } from "next";
import CreateGroup from "./create-group";

export const metadata: Metadata = {
  title: "Create your first group | AjoFlow",
  description: "Set up a contribution group and invite its members.",
};

export default function CreateGroupPage() {
  return <CreateGroup />;
}
