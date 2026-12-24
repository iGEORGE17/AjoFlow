import type { Metadata } from "next";
import SupportRequest from "./support-request";

export const metadata: Metadata = {
  title: "Support request | AjoFlow",
  description: "A support request and its replies.",
};

export default function SupportRequestPage() {
  return <SupportRequest />;
}
