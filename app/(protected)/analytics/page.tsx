import React from "react";
import { getTranslations } from "next-intl/server";
import { redirect } from "next/navigation";
import { requireAdmin } from "@/lib/actions/auth/authz.server";
import AnalyticsCard from "@/components/analytics/AnalyticsCard";
import UserGrowthChart from "@/components/analytics/UserGrowthChart";

export default async function AnalyticsPage() {
  const t = await getTranslations("adminOps.analyticsPage");
  try {
    await requireAdmin();
  } catch {
    redirect("/dashboard");
  }

  return (
    <main className="p-6">
      <div className="mb-6">
        <h1 className="text-2xl font-semibold">{t("title")}</h1>
        <p className="text-sm text-slate-600 mt-1">{t("description")}</p>
      </div>

      <div className="grid grid-cols-1 gap-6 md:grid-cols-2 xl:grid-cols-3">
        <div className="md:col-span-2 xl:col-span-3">
          <AnalyticsCard title={t("growth")} subtitle={t("growthDescription")}>
            <UserGrowthChart />
          </AnalyticsCard>
        </div>

        <AnalyticsCard
          title={t("tutorAttendance")}
          subtitle={t("tutorAttendanceDescription")}
          className="border-black"
        >
          <div className="h-48 w-full flex items-center justify-center text-slate-400">
            {t("placeholder")}
          </div>
        </AnalyticsCard>

        <AnalyticsCard
          title={t("studentAttendance")}
          subtitle={t("studentAttendanceDescription")}
          className="border-black"
        >
          <div className="h-48 w-full flex items-center justify-center text-slate-400">
            {t("placeholder")}
          </div>
        </AnalyticsCard>

        <AnalyticsCard title={t("cancellations")} subtitle={t("cancellationDescription")}>
          <div className="h-48 w-full flex items-center justify-center text-slate-400">
            {t("placeholder")}
          </div>
        </AnalyticsCard>

        <AnalyticsCard title={t("quickStats")} subtitle={t("snapshot")}>
          <div className="grid grid-cols-2 gap-4">
            <div className="rounded bg-slate-50 p-3 text-center">
              {t("totalSessions")}
              <br />
              <span className="text-lg font-bold">—</span>
            </div>
            <div className="rounded bg-slate-50 p-3 text-center">
              {t("cancellationCount")}
              <br />
              <span className="text-lg font-bold">—</span>
            </div>
          </div>
        </AnalyticsCard>

        <AnalyticsCard title={t("feed")} subtitle={t("incoming")}>
          <div className="h-48 w-full overflow-auto text-sm text-slate-500 p-2">
            {t("noEvents")}
          </div>
        </AnalyticsCard>
      </div>
    </main>
  );
}
