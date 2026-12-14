import type { Metadata } from "next";
import Contributions from "../contributions";

export const metadata: Metadata = { title: "Empty contributions | AjoFlow" };

export default function EmptyContributionsPage() {
  return <Contributions />;
}
