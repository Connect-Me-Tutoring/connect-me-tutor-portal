import StudentList from "@/components/tutor/StudentList";
import { PageLoader } from "@/components/ui/page-loader";
import SkeletonTable from "@/components/ui/skeleton";

import { cachedGetProfile, cachedGetTutorStudents } from "@/lib/actions/cache";
import { cachedGetUser } from "@/lib/actions/user/actions";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { getTranslations } from "next-intl/server";

async function MyStudentsData() {
  const user = await cachedGetUser();
  if (!user) redirect("/");
  const profile = await cachedGetProfile(user.id);
  if (!profile) throw new Error("Profile not found");
  const students = await cachedGetTutorStudents(profile.id);

  return <StudentList key={profile.id} initialStudents={students} />;
}

export default async function MyStudentsPage() {
  const t = await getTranslations("tutorPages.myStudents");
  return (
    <main className="p-8">
      <h1 className="text-3xl font-bold mb-6">{t("heading")}</h1>
      <div className="flex space-x-6">
        <div className="flex-grow min-w-0 bg-white rounded-lg shadow p-6">
          {" "}
          <Suspense fallback={<SkeletonTable />}>
            <MyStudentsData />{" "}
          </Suspense>
        </div>
      </div>
    </main>
  );
}
