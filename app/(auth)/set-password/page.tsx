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

const formSchema = z
  .object({
    password: z.string().min(8, {
      message: "Password must be at least 8 characters",
    }),
    confirmPassword: z.string().min(8, {
      message: "Password must be at least 8 characters",
    }),
  })
  .refine((data) => data.password === data.confirmPassword, {
    message: "Passwords do not match",
    path: ["confirmPassword"],
  });

export default function ResetPassword() {
  const supabase = createClient();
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
          setErrorMessage(
            "Your reset session has expired. Request a new code to reset your password.",
          );
          return;
        }
        if (error.code === "same_password" || error.code === "weak_password") {
          setErrorMessage(error.message);
          return;
        }
        throw error;
      }
      if (!resetData.user) throw new Error("Password update returned no user");
      toast.success("Login information updated");
      window.location.assign("/");
    } catch (error) {
      console.error("Password update error:", error);
      setErrorMessage(
        passwordResetError(error, "We couldn't update your password. Please try again."),
      );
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
                <h1 className="text-2xl text-center font-bold">Set your Password</h1>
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
                        <FormLabel>Enter your new password</FormLabel>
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
                        <FormLabel>Confirm your new password</FormLabel>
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
                    {showPassword ? "Hide passwords" : "Show passwords"}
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
                    {isLoading ? "Updating..." : "Set Password"}
                  </Button>
                  <Link href="/forgot-password" className="text-sm text-center underline">
                    Request a new reset code
                  </Link>
                  <p className="text-xs text-center text-muted-foreground">
                    By setting your password you agree to our{" "}
                    <Link href="/privacy" className="underline">
                      Privacy Policy
                    </Link>
                    .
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
