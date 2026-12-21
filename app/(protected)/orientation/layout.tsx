import { redirect } from "next/navigation";
import { localizedPageTitle } from "@/i18n/page-metadata";

import DashboardLayout from "@/components/dashboard/dashboard-layout";
import { cachedGetProfile } from "@/lib/actions/cache";
import { getUserProfiles } from "@/lib/actions/profile/server.actions";
import { cachedGetUser } from "@/lib/actions/user/actions";
import { hasTutorOrientationAccess } from "@/lib/orientation/config.server";
import DashboardProviders from "../dashboard/dashboardprovider";

export async function generateMetadata() {
  return { title: await localizedPageTitle("orientation") };
}

export const dynamic = "force-dynamic";

export default async function OrientationLayout({ children }: { children: React.ReactNode }) {
  const user = await cachedGetUser().catch(() => null);
  if (!user) redirect("/");

  const profile = await cachedGetProfile(user.id);
  if (!profile || !(await hasTutorOrientationAccess(profile))) redirect("/dashboard");

  const userProfiles = profile.userId ? getUserProfiles(profile.userId) : Promise.resolve([]);

  return (
    <DashboardProviders initialProfile={profile}>
      <DashboardLayout orientationEnabled profile={profile} userProfilesPromise={userProfiles}>
        {children}
      </DashboardLayout>
    </DashboardProviders>
  );
}
