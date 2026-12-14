import type { Metadata } from "next";
import OnboardingWizard from "./onboarding-wizard";

export const metadata: Metadata = {
  title: "Organizer setup | AjoFlow",
  description: "Set up your AjoFlow organizer workspace.",
};

export default function OnboardingPage() {
  return <OnboardingWizard />;
}
