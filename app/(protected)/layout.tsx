import { Inter } from "next/font/google";
import { localizedPageTitle } from "@/i18n/page-metadata";
// import { supabase } from "@/lib/supabase/server"
const inter = Inter({ subsets: ["latin"] });

export async function generateMetadata() {
  return { title: await localizedPageTitle("dashboard") };
}

export default async function Layout({ children }: { children: React.ReactNode }) {
  return <div className="flex-col h-full w-full m-auto">{children}</div>;
}
