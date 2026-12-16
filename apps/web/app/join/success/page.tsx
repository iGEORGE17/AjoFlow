import type { Metadata } from "next";
import JoinSuccess from "../join-success";

export const metadata: Metadata = {
  title: "You’re in | AjoFlow",
  description: "Your AjoFlow group membership is ready.",
};

export default async function JoinSuccessPage({
  searchParams,
}: {
  searchParams: Promise<{ code?: string | string[]; position?: string | string[] }>;
}) {
  const params = await searchParams;
  const code = Array.isArray(params.code) ? params.code[0] : params.code;
  const position = Array.isArray(params.position) ? params.position[0] : params.position;
  return <JoinSuccess code={code ?? ""} position={position ?? ""} />;
}
