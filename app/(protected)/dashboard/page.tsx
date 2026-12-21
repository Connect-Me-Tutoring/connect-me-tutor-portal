import AdminHome from "@/components/admin/AdminHome";
// import Dashboard from "@/components/dashboard/dashboard";
import StudentDashboard from "@/components/student/StudentDashboard";
import TutorDashboard from "@/components/tutor/dashboard";
import SkeletonTable from "@/components/ui/skeleton";
import { getMeetings } from "@/lib/actions/meeting/server.actions";
import { cachedGetProfile } from "@/lib/actions/cache";
import { getTutorSessions } from "@/lib/actions/session/server.actions";
import { getStudentSessions } from "@/lib/actions/session/server.actions";
import { cachedGetUser } from "@/lib/actions/user/actions";
import { Meeting, Profile, Session } from "@/types";
import { isInEasternWeek } from "@/lib/utils/timezone";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { DashboardContextProvider } from "@/lib/contexts/dashboardContext";
import { getProfile } from "@/lib/actions/profile/server.actions";
import { logEvent } from "@/lib/posthog";
import { getTranslations } from "next-intl/server";

/** Statuses that put a session in the past bucket: it has happened and needs no more action. */
const PAST_SESSION_STATUSES: Session["status"][] = [
  "Complete",
  "Cancelled",
  "Unconfirmed",
  "Student Did Not Attend",
];

async function TutorDashboardPage({
  profile,
  meetings,
}: {
  profile: Profile;
  meetings: Promise<Meeting[] | null>;
}) {
  const sessions = getTutorSessions(profile.id, {
    orderBy: "date",
    ascending: true,
  });

  const activeTutorSessions = sessions.then((sessions) =>
    sessions.filter((session) => session.status === "Active"),
  );

  const pastTutorSessions = sessions.then((sessions) =>
    sessions.filter((session) => PAST_SESSION_STATUSES.includes(session.status)).toReversed(),
  );

  const currentTutorSessions = sessions.then((sessions) => {
    const now = new Date();
    return sessions.filter((session) => isInEasternWeek(session.date, now));
  });

  return (
    <Suspense fallback={<SkeletonTable />}>
      <DashboardContextProvider
        key={profile.id}
        initialProfile={profile}
        promises={{
          currentSessionsPromise: currentTutorSessions,
          activeSessionsPromise: activeTutorSessions,
          pastSessionsPromise: pastTutorSessions,
          meetingsPromise: meetings,
        }}
      >
        <TutorDashboard key={profile.id} />
      </DashboardContextProvider>
    </Suspense>
  );
}

async function StudentDashboardPage({
  profile,
  meetings,
}: {
  profile: Profile;
  meetings: Promise<Meeting[] | null>;
}) {
  const sessions = getStudentSessions(profile.id, {
    orderBy: "date",
    ascending: true,
  });

  const currentStudentSessions = sessions.then((sessions) => {
    const now = new Date();
    return sessions.filter((session) => isInEasternWeek(session.date, now));
  });

  const activeStudentSessions = sessions.then((sessions) =>
    sessions.filter((session) => session.status == "Active"),
  );

  const pastStudentSessions = sessions.then((sessions) =>
    sessions.filter((session) => PAST_SESSION_STATUSES.includes(session.status)).toReversed(),
  );

  return (
    <Suspense fallback={<SkeletonTable />}>
      <DashboardContextProvider
        key={profile.id}
        initialProfile={profile}
        promises={{
          currentSessionsPromise: currentStudentSessions,
          activeSessionsPromise: activeStudentSessions,
          pastSessionsPromise: pastStudentSessions,
          meetingsPromise: meetings,
        }}
      >
        <StudentDashboard key={profile.id} />
      </DashboardContextProvider>
    </Suspense>
  );
}

export default async function DashboardPage() {
  const user = await cachedGetUser();
  if (!user) {
    await logEvent("dashboard_redirect_unauthenticated", {});
    redirect("/");
  }
  const profile = await cachedGetProfile(user.id);
  if (!profile) {
    const t = await getTranslations("dashboardMisc.dashboardHome");
    throw new Error(t("noProfileFound"));
  }
  const meetings = getMeetings({ omit: ["Zoom Link HQ"] });

  return (
    <>
      {profile.role === "Student" && (
        <StudentDashboardPage key={profile.id} profile={profile} meetings={meetings} />
      )}
      {profile.role === "Tutor" && (
        <TutorDashboardPage key={profile.id} profile={profile} meetings={meetings} />
      )}
      {profile.role === "Admin" && (
        <Suspense fallback={<SkeletonTable />}>
          <AdminHome />
        </Suspense>
      )}
    </>
  );
}
