"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { getErrorMessage } from "@/lib/utils/error";
import english from "@/messages/en/common.json";
import spanish from "@/messages/es/common.json";
import { isValidLocale, localeCookieName, type Locale } from "@/i18n/config";

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const [locale, setLocale] = useState<Locale>("en");
  useEffect(() => {
    console.error("Global application error:", error);
    const cookie = document.cookie
      .split("; ")
      .find((entry) => entry.startsWith(localeCookieName + "="))
      ?.split("=")[1];
    const preferred = cookie ?? navigator.language.split("-")[0];
    if (isValidLocale(preferred)) setLocale(preferred);
  }, [error]);
  const messages = locale === "es" ? spanish.errors : english.errors;

  return (
    <html lang={locale}>
      <body className="flex min-h-screen items-center justify-center p-6 bg-gray-50 text-gray-900 font-sans">
        <div className="w-full max-w-md p-8 border border-gray-300 rounded-xl bg-white text-center flex flex-col items-center gap-4 shadow-sm">
          <h1 className="text-xl font-bold">{messages.title}</h1>
          <p className="text-sm text-gray-600">
            {getErrorMessage(error, messages.pageDescription)}
          </p>
          <div className="flex gap-3 mt-2">
            <button
              type="button"
              onClick={() => reset()}
              className="px-4 py-2 bg-blue-500 text-white text-sm font-medium rounded-md hover:bg-blue-600 cursor-pointer border-none"
            >
              {messages.retry}
            </button>
            <Link
              href="/"
              className="px-4 py-2 bg-gray-100 text-gray-700 text-sm font-medium rounded-md hover:bg-gray-200 border border-gray-300 text-decoration-none"
            >
              {messages.home}
            </Link>
          </div>
        </div>
      </body>
    </html>
  );
}
