import type { Metadata } from "next";
import Contributions from "./contributions";

export const metadata: Metadata = {
  title: "Contributions | AjoFlow",
  description: "Track member payments and review contribution receipts.",
};

export default function ContributionsPage() {
  return <Contributions />;
}
