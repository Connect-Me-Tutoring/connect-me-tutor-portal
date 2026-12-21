import { getTranslations } from "next-intl/server";

type PageTitle =
  | "app"
  | "login"
  | "dashboard"
  | "orientation"
  | "tutorOrientation"
  | "slideshow"
  | "walkthrough"
  | "experiencedTutor"
  | "tutorManual"
  | "continue"
  | "parentalPermission";

export async function localizedPageTitle(page: PageTitle) {
  const t = await getTranslations("common.pageTitles");
  return `${t(page)} | Connect Me`;
}
