import { Inter } from "next/font/google";
import { localizedPageTitle } from "@/i18n/page-metadata";

import { redirect } from "next/navigation";

import { getSessionUserProfile } from "@/lib/actions/user/client.actions";
const inter = Inter({ subsets: ["latin"] });

export async function generateMetadata() {
  return { title: await localizedPageTitle("dashboard") };
}

export default async function Layout({ children }: { children: React.ReactNode }) {
  // const data = await getSessionUserProfile();

  // const role = data?.role;

  /*if (role === "Tutor") {
    return redirect("/dashboard");
  }*/

  return <>{children}</>;
}
