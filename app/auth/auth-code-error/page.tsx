import Link from "next/link";
import { useTranslations } from "next-intl";
import Logo from "@/components/ui/logo";
import { Button } from "@/components/ui/button";

// Expired or already-used email links (invites included) land here from /auth/confirm/verify.
// Forgot password sends a fresh 6-digit code, which also works for invited users who
// never set a password, then continues to /set-password.
export default function AuthError() {
  const t = useTranslations("auth.authCodeError");

  return (
    <>
      <section className="flex flex-row ">
        <div className="absolute left-8 top-8">
          <Logo />
        </div>
      </section>
      <section className="flex flex-row justify-center items-center min-h-screen">
        <section className="w-full flex flex-col items-center ">
          <div className="container h-full mx-auto max-w-lg p-10 flex flex-col items-center justify-center align-center">
            <div className="p-8 flex flex-col items-center justify-center gap-4 border border-gray-300 rounded-xl">
              <div className="flex flex-col gap-3">
                <h1 className="text-2xl text-center font-bold">{t("title")}</h1>
                <p className="text-sm text-center text-gray-600">{t("description")}</p>
                <p className="text-sm text-center text-gray-600">{t("securityFilterNote")}</p>
              </div>
              <Button asChild className="w-full bg-blue-400">
                <Link href="/forgot-password">{t("getNewCode")}</Link>
              </Button>
              <Link href="/" className="text-sm text-gray-600 hover:underline">
                {t("backToLogin")}
              </Link>
            </div>
          </div>
        </section>
      </section>
    </>
  );
}
