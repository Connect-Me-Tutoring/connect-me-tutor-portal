"use client";

import Logo from "@/components/ui/logo";
import { createClient } from "@/lib/supabase/client";
import { withAuthTimeout, passwordResetError } from "@/lib/auth/password-reset";
import { useState, useRef } from "react";
import { Button } from "@/components/ui/button";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import * as z from "zod";
import Link from "next/link";
import toast, { Toaster } from "react-hot-toast";
import { useTranslations } from "next-intl";

export default function ResetPassword() {
  const supabase = createClient();
  const t = useTranslations("auth.setPassword");
  const tCommon = useTranslations("auth.common");

  const formSchema = z
    .object({
      password: z.string().min(8, {
        message: t("errors.passwordMin"),
      }),
      confirmPassword: z.string().min(8, {
        message: t("errors.passwordMin"),
      }),
    })
    .refine((data) => data.password === data.confirmPassword, {
      message: tCommon("errors.passwordsNoMatch"),
      path: ["confirmPassword"],
    });
  const [isLoading, setIsLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const pending = useRef(false);

  const form = useForm<z.infer<typeof formSchema>>({
    resolver: zodResolver(formSchema),
    defaultValues: { password: "", confirmPassword: "" },
  });

  const confirmPasswords = async (values: z.infer<typeof formSchema>) => {
    if (pending.current) return;
    pending.current = true;
    setErrorMessage("");
    setIsLoading(true);
    try {
      const { data: resetData, error } = await withAuthTimeout(
        supabase.auth.updateUser({
          password: values.password,
        }),
      );
      if (error) {
        if (error.code === "session_not_found" || error.name === "AuthSessionMissingError") {
          setErrorMessage(t("errors.sessionExpired"));
          return;
        }
        if (error.code === "same_password" || error.code === "weak_password") {
          setErrorMessage(error.message);
          return;
        }
        throw error;
      }
      if (!resetData.user) throw new Error("Password update returned no user");
      toast.success(t("toasts.success"));
      window.location.assign("/");
    } catch (error) {
      console.error("Password update error:", error);
      setErrorMessage(passwordResetError(error, t("errors.updateFailed")));
    } finally {
      pending.current = false;
      setIsLoading(false);
    }
  };

  return (
    <>
      <Toaster />
      <section className="flex flex-row ">
        <div className="absolute left-8 top-8">
          <Logo />
        </div>
      </section>
      <section className="flex flex-row justify-center items-center min-h-screen">
        <section className="w-full flex flex-col items-center ">
          <div className="container h-full mx-auto max-w-lg p-10 flex flex-col items-center justify-center align-center">
            <div className="p-8 flex flex-col items-center justify-center gap-4 border border-border rounded-xl">
              <div className="flex flex-col gap-3">
                <h1 className="text-2xl text-center font-bold">{t("title")}</h1>
              </div>
              <Form {...form}>
                <form
                  method="post"
                  onSubmit={(event) => form.handleSubmit(confirmPasswords)(event)}
                  className="container mx-auto w-full max-w-[400px] grid gap-4"
                >
                  <FormField
                    control={form.control}
                    name="password"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>{t("newPasswordLabel")}</FormLabel>
                        <FormControl>
                          <Input
                            type={showPassword ? "text" : "password"}
                            autoComplete="new-password"
                            disabled={isLoading}
                            {...field}
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  <FormField
                    control={form.control}
                    name="confirmPassword"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>{t("confirmPasswordLabel")}</FormLabel>
                        <FormControl>
                          <Input
                            type={showPassword ? "text" : "password"}
                            autoComplete="new-password"
                            disabled={isLoading}
                            {...field}
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  <Button
                    type="button"
                    variant="link"
                    className="text-connect-me-gray-2"
                    onClick={() => setShowPassword((shown) => !shown)}
                    aria-pressed={showPassword}
                  >
                    {showPassword ? t("hidePasswords") : t("showPasswords")}
                  </Button>
                  {errorMessage && (
                    <p role="alert" className="text-sm text-destructive">
                      {errorMessage}
                    </p>
                  )}
                  <Button
                    type="submit"
                    className="w-full bg-connect-me-blue-3 hover:bg-connect-me-blue-4"
                    disabled={isLoading}
                  >
                    {isLoading ? t("updating") : t("submit")}
                  </Button>
                  <Link href="/forgot-password" className="text-sm text-center underline">
                    {t("requestNewCode")}
                  </Link>
                  <p className="text-xs text-center text-muted-foreground">
                    {t.rich("privacyAgreement", {
                      link: (chunks) => (
                        <Link href="/privacy" className="underline">
                          {chunks}
                        </Link>
                      ),
                    })}
                  </p>
                </form>
              </Form>
            </div>
          </div>
        </section>
      </section>
    </>
  );
}
