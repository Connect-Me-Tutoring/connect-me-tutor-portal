import { useTranslations } from "next-intl";
import { useCallback } from "react";

export function useChartText() {
  const t = useTranslations("adminOps");
  const messages = Object.fromEntries(t.raw("chartText") as [string, string][]);
  const extra = Object.fromEntries(t.raw("chartExtra") as [string, string][]);
  return useCallback((text: string) => extra[text] ?? messages[text] ?? text, [extra, messages]);
}
