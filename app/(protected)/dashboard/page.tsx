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
import { endOfWeek, startOfWeek } from "date-fns";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { DashboardContextProvider } from "@/lib/contexts/dashboardContext";
import { getProfile } from "@/lib/actions/profile/server.actions";
import { logEvent } from "@/lib/posthog";

/** Statuses that put a session in the past bucket: it has happened and needs no more action. */
const PAST_SESSION_STATUSES: Session["status"][] = [
  // These statuses belong in history rather than a member's current work queue.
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
  // Start with one session query, then derive the tutor's dashboard sections from that shared result.
  const sessions = getTutorSessions(profile.id, {
    orderBy: "date",
    ascending: true,
  });

  const activeTutorSessions = sessions.then((sessions) =>
    // Active sessions are the subset that may still need a status update or exit form.
    sessions.filter((session) => session.status === "Active"),
  );

  const pastTutorSessions = sessions.then((sessions) =>
    // Historical sessions are split out to keep the current dashboard focused on upcoming work.
    sessions.filter((session) => PAST_SESSION_STATUSES.includes(session.status)).toReversed(),
  );

  const currentTutorSessions = sessions.then((sessions) => {
    // Current sessions are today's schedule and power the most prominent tutor dashboard section.
    const now = new Date();
    const start = startOfWeek(now);
    const end = endOfWeek(now);
    return sessions.filter((session) => {
      const sessionDate = new Date(session.date);
      return sessionDate >= start && sessionDate <= end;
    });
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
  // Students use the same session source but receive views tailored to their own upcoming work.
  const sessions = getStudentSessions(profile.id, {
    orderBy: "date",
    ascending: true,
  });

  const currentStudentSessions = sessions.then((sessions) => {
    // Keep today's sessions distinct so students can quickly find the class that is happening now.
    const now = new Date();
    const start = startOfWeek(now);
    const end = endOfWeek(now);
    return sessions.filter((session) => {
      const sessionDate = new Date(session.date);
      return sessionDate >= start && sessionDate <= end;
    });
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
  // The active profile determines which dashboard and server data shape this route renders.
  const user = await cachedGetUser();
  if (!user) {
    await logEvent("dashboard_redirect_unauthenticated", {});
    redirect("/");
  }
  const profile = await cachedGetProfile(user.id);
  if (!profile) throw new Error("No Profile found");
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
