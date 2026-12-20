import { useTranslations } from "next-intl";
import { useCallback } from "react";

export function useChartText() {
  const t = useTranslations("adminOps");
  const messages = t.raw("chartText") as Record<string, string>;
  const extra = t.raw("chartExtra") as Record<string, string>;
  return useCallback((text: string) => extra[text] ?? messages[text] ?? text, [extra, messages]);
}
