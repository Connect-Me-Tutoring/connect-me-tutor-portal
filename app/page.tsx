import LoginForm from "@/components/auth/LoginForm";
import { LoginTestimonial } from "@/components/auth/LoginTestimonial";
import Logo from "@/components/ui/logo";
import Link from "next/link";
import { selectRandomLoginQuote } from "@/lib/login/select-random-login-quote";
import type { Metadata } from "next";
import { connection } from "next/server";
import { getTranslations } from "next-intl/server";
import { localizedPageTitle } from "@/i18n/page-metadata";

export async function generateMetadata(): Promise<Metadata> {
  return { title: await localizedPageTitle("login"), description: "Connect Me Tutor Portal" };
}
export default async function LoginPage() {
  await connection();
  const quote = selectRandomLoginQuote();
  const t = await getTranslations("auth.login");
  const common = await getTranslations("common.uiLabels");

  return (
    <section className="flex flex-col md:flex-row ">
      <section className="lg:hidden flex flex-col p-1 items-center justify-center bg-white shadow-md">
        <Logo />
      </section>
      <section className="hidden lg:flex flex-col w-1/2 h-full lg:h-[100vh] bg-[#d9ebff] rounded-xl">
        <div className="absolute left-8 top-8">
          <Logo />
        </div>
        <div className="h-5/6" />
        <LoginTestimonial quote={quote} translations={t.raw("quotes") as Record<string, string>} />
      </section>
      <section className="w-full h-full lg:w-1/2 flex flex-col items-center justify-center p-4 lg:p-20">
        <div className="w-full h-full flex flex-col items-center justify-center gap-8 px-5 lg:px-20 py-20 rounded-xl">
          <div className="flex flex-col gap-1 w-full">
            <h1 className="text-4xl text-center font-bold">{t("welcomeBack")}</h1>
            <p className="text-sm text-center opacity-50">{t("subtitle")}</p>
          </div>

          <LoginForm />
          <p className="text-xs text-center opacity-60">
            <Link href="/privacy" className="underline">
              {common("privacy")}
            </Link>
          </p>
        </div>
      </section>
    </section>
  );
}
