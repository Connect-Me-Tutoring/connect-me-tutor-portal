import Link from "next/link";
import { redirect } from "next/navigation";
import { MyTutorCard } from "@/components/student/MyTutorCard";
import { cachedGetProfile } from "@/lib/actions/cache";
import { cachedGetUser } from "@/lib/actions/user/actions";
import { getMyTutors } from "@/lib/student/my-tutors.server";

export default async function MyTutorPage() {
  const user = await cachedGetUser();
  if (!user) redirect("/");
  const profile = await cachedGetProfile(user.id);
  if (profile?.role !== "Student") redirect("/dashboard");

  const tutors = await getMyTutors(profile.id);

  return (
    <div className="p-4 sm:p-8">
      <h1 className="mb-6 text-3xl font-bold">{tutors.length > 1 ? "My Tutors" : "My Tutor"}</h1>
      {tutors.length === 0 ? (
        <p className="text-muted-foreground">
          You don&apos;t have a tutor yet. Questions?{" "}
          <Link href="/dashboard/chats" className="font-medium underline">
            Message the Connect Me team
          </Link>
          .
        </p>
      ) : (
        <div className="grid max-w-3xl gap-6">
          {tutors.map((tutor) => (
            <MyTutorCard key={tutor.id} tutor={tutor} />
          ))}
        </div>
      )}
    </div>
  );
}
