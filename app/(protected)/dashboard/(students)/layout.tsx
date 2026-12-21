import { Inter } from "next/font/google";
import { localizedPageTitle } from "@/i18n/page-metadata";

import { redirect } from "next/navigation";

import { cachedGetUser } from "@/lib/actions/user/actions";
import { cachedGetProfile } from "@/lib/actions/cache";
import { getStudentSessions } from "@/lib/actions/session/server.actions";
import { endOfWeek, startOfWeek } from "date-fns";
import { getMeetings } from "@/lib/actions/meeting/server.actions";
const inter = Inter({ subsets: ["latin"] });

export async function generateMetadata() {
  return { title: await localizedPageTitle("dashboard") };
}

export default async function Layout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
