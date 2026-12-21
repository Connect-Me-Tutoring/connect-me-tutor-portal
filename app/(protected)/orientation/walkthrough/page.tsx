import type { Metadata } from "next";
import { localizedPageTitle } from "@/i18n/page-metadata";

import { TutorPortalSandbox } from "@/components/orientation/walkthrough/TutorPortalSandbox";

export async function generateMetadata(): Promise<Metadata> {
  return {
    title: await localizedPageTitle("walkthrough"),
    description: "Practice the tutor portal in a safe, guided environment.",
  };
}

export default function PortalWalkthroughPage() {
  return <TutorPortalSandbox />;
}
