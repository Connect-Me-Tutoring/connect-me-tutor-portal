import type { Metadata } from "next";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { localizedPageTitle } from "@/i18n/page-metadata";

export async function generateMetadata(): Promise<Metadata> {
  return { title: await localizedPageTitle("parentalPermission"), robots: { index: false } };
}

// Landing page for links emailed by the retired parent-approval flow (last links
// expire 2026-10-27). Consent is now collected at intake, so there is nothing to do.
export default async function ParentalConsentPage() {
  const t = await getTranslations("common.consent");
  return (
    <main className="mx-auto max-w-xl px-4 py-12 space-y-4">
      <h1 className="text-2xl font-bold">{t("title")}</h1>
      <p>{t("description")}</p>
      <p>
        {t("contact")} info@connectmego.org.{" "}
        <Link href="/privacy" className="underline">
          {t("privacy")}
        </Link>
        .
      </p>
    </main>
  );
}
