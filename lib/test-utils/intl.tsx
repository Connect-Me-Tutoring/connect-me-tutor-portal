import fs from "node:fs";
import path from "node:path";
import React from "react";
import { NextIntlClientProvider } from "next-intl";
import { namespaces } from "@/i18n/config";

// The English messages for every namespace, keyed the way i18n/request.ts loads them.
const messages = Object.fromEntries(
  namespaces.map((namespace) => [
    namespace,
    JSON.parse(
      fs.readFileSync(path.join(process.cwd(), "messages", "en", `${namespace}.json`), "utf8"),
    ),
  ]),
);

/** Wraps components that call useTranslations in tests, with the English messages. */
export function IntlWrapper({ children }: { children: React.ReactNode }) {
  return (
    <NextIntlClientProvider locale="en" messages={messages} timeZone="America/New_York">
      {children}
    </NextIntlClientProvider>
  );
}
