import type { Metadata } from "next";
import GroupPreview from "../join-flow";

export const metadata: Metadata = {
  title: "Group invitation | AjoFlow",
  description: "Review a contribution group before joining.",
};

export default async function GroupPreviewPage({
  searchParams,
}: {
  searchParams: Promise<{ code?: string | string[] }>;
}) {
  const params = await searchParams;
  const code = Array.isArray(params.code) ? params.code[0] : params.code;
  return <GroupPreview code={code ?? ""} />;
}
