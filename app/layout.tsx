import type { Metadata } from "next";
import { Inter } from "next/font/google";
import { SpeedInsights } from "@vercel/speed-insights/next";
import { NextIntlClientProvider } from "next-intl";
import { getLocale, getMessages } from "next-intl/server";
import "./globals.css";
import { PostHogProvider } from "../components/PostHogProvider";
import { AppProviders } from "@/components/providers/app-providers";
import { localizedPageTitle } from "@/i18n/page-metadata";

const inter = Inter({ subsets: ["latin"] });

export async function generateMetadata(): Promise<Metadata> {
  return { title: await localizedPageTitle("app"), description: "Connect Me Tutor Portal" };
}

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const locale = await getLocale();
  const messages = await getMessages();

  return (
    <html lang={locale}>
      <body className={inter.className} suppressHydrationWarning>
        <NextIntlClientProvider locale={locale} messages={messages}>
          <PostHogProvider>
            <AppProviders>{children}</AppProviders>
            {/* <SpeedInsights /> */}
          </PostHogProvider>
        </NextIntlClientProvider>
      </body>
    </html>
  );
}
