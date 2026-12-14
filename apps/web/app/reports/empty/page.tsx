import type { Metadata } from "next";
import Reports from "../reports";

export const metadata: Metadata = { title: "Empty reports | AjoFlow" };

export default function EmptyReportsPage() {
  return <Reports />;
}
