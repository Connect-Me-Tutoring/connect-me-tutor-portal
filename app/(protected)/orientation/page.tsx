import type { Metadata } from "next";
import { localizedPageTitle } from "@/i18n/page-metadata";

import { OrientationLanding } from "@/components/orientation/OrientationLanding";
import { cachedGetProfile } from "@/lib/actions/cache";
import { cachedGetUser } from "@/lib/actions/user/actions";
import { isTutorOrientationRequired } from "@/lib/orientation/navigation";

export async function generateMetadata(): Promise<Metadata> {
  return {
    title: await localizedPageTitle("tutorOrientation"),
    description: "Review the essentials for tutoring with Connect Me.",
  };
}

export default async function TutorOrientationPage() {
  const user = await cachedGetUser();
  const profile = user ? await cachedGetProfile(user.id) : null;

  return (
    <OrientationLanding
      previewMode={profile?.role === "Admin"}
      optional={profile?.role === "Tutor" && !isTutorOrientationRequired(profile)}
    />
  );
}
