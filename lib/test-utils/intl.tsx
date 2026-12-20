import fs from "node:fs";
import path from "node:path";
import React from "react";
import { NextIntlClientProvider } from "next-intl";
import { namespaces } from "@/i18n/config";

import type { Locale } from "@/i18n/config";

const messages = Object.fromEntries(
  (["en", "es"] as const).map((locale) => [
    locale,
    Object.fromEntries(
      namespaces.map((namespace) => [
        namespace,
        JSON.parse(
          fs.readFileSync(
            path.join(process.cwd(), "messages", locale, `${namespace}.json`),
            "utf8",
          ),
        ),
      ]),
    ),
  ]),
);

/** Wraps components that call useTranslations in tests, with the English messages. */
export function IntlWrapper({
  children,
  locale = "en",
}: {
  children: React.ReactNode;
  locale?: Locale;
}) {
  return (
    <NextIntlClientProvider locale={locale} messages={messages[locale]} timeZone="America/New_York">
      {children}
    </NextIntlClientProvider>
  );
}
