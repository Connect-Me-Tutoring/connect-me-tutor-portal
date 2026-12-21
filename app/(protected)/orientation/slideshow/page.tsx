import type { Metadata } from "next";
import { localizedPageTitle } from "@/i18n/page-metadata";
import { getTranslations } from "next-intl/server";
import { ChevronLeft } from "lucide-react";
import Link from "next/link";

import { OrientationSlideshow } from "@/components/orientation/OrientationSlideshow";

export async function generateMetadata(): Promise<Metadata> {
  return {
    title: await localizedPageTitle("slideshow"),
    description: "Review Connect Me tutor policies and frequently asked questions.",
  };
}

export default async function OrientationSlideshowPage() {
  const t = await getTranslations("orientation.slideshow");
  return (
    <div className="flex h-[calc(100dvh-4.25rem)] min-h-0 flex-col overflow-hidden p-4 sm:p-6 lg:p-8">
      <Link
        className="mb-3 inline-flex shrink-0 items-center gap-1 self-start text-sm text-muted-foreground hover:text-foreground"
        href="/orientation"
      >
        <ChevronLeft aria-hidden="true" className="h-4 w-4" />
        {t("orientation")}
      </Link>
      <header className="mb-4 shrink-0">
        <h1 className="text-2xl font-bold sm:text-3xl">{t("title")}</h1>
        <p className="mt-2 text-muted-foreground">{t("description")}</p>
      </header>
      <OrientationSlideshow className="min-h-0 flex-1" />
    </div>
  );
}
