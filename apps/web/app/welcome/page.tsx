import type { Metadata } from "next";
import Welcome from "./welcome";

export const metadata: Metadata = {
  title: "Welcome to AjoFlow",
  description: "Choose how you want to use AjoFlow: organize a savings circle or join as a member.",
};

export default function WelcomePage() {
  return <Welcome />;
}
