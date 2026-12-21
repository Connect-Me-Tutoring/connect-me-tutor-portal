"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { getErrorMessage } from "@/lib/utils/error";
import ReportIssueDialog from "@/components/dashboard/ReportIssueDialog";

export default function DashboardError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const router = useRouter();
  const t = useTranslations("dashboardMisc.error");
  const nav = useTranslations("common.nav");
  const [reportOpen, setReportOpen] = useState(false);

  useEffect(() => {
    console.error("Dashboard error:", error);
  }, [error]);

  return (
    <div className="flex min-h-[40vh] flex-col items-center justify-center gap-4 p-8 text-center">
      <h2 className="text-lg font-semibold">{t("heading")}</h2>
      <p className="max-w-md text-sm text-muted-foreground">
        {getErrorMessage(error, t("defaultMessage"))}
      </p>
      <div className="flex flex-wrap items-center justify-center gap-2">
        <Button type="button" variant="outline" onClick={() => reset()}>
          {t("tryAgain")}
        </Button>
        <Button type="button" onClick={() => router.push("/dashboard")}>
          {t("goHome")}
        </Button>
        <Button type="button" variant="ghost" onClick={() => setReportOpen(true)}>
          {nav("reportIssue")}
        </Button>
      </div>

      <ReportIssueDialog open={reportOpen} onOpenChange={setReportOpen} />
    </div>
  );
}
