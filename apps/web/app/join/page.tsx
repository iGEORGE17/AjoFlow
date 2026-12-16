import type { Metadata } from "next";
import JoinGroup from "./join-group";

export const metadata: Metadata = {
  title: "Join a group | AjoFlow",
  description: "Enter an AjoFlow invitation code to preview and join a contribution group.",
};

export default async function JoinGroupPage({
  searchParams,
}: {
  searchParams: Promise<{ code?: string | string[] }>;
}) {
  const params = await searchParams;
  const code = Array.isArray(params.code) ? params.code[0] : params.code;
  return <JoinGroup initialCode={code ?? ""} />;
}
