"use client";

import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import toast from "react-hot-toast";
import { Loader2, Mail, Send } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import {
  getSpotCheckCcSettings,
  sendSpotCheckPreviewEmails,
  updateSpotCheckCcSettings,
} from "@/lib/actions/spot-check/server.actions";
import { MAX_CC_EMAILS_PER_DAY } from "@/lib/spot-check/rules";

/** Monday first, as operations assigns days; values are spot_check_cc weekdays (0 = Sunday). */
const DAYS = [
  { weekday: 1, label: "Monday" },
  { weekday: 2, label: "Tuesday" },
  { weekday: 3, label: "Wednesday" },
  { weekday: 4, label: "Thursday" },
  { weekday: 5, label: "Friday" },
  { weekday: 6, label: "Saturday" },
  { weekday: 0, label: "Sunday" },
];

const splitEmails = (value: string) =>
  value
    .split(/[\s,;]+/)
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);

const emailList = z
  .string()
  .refine((value) => splitEmails(value).every((e) => z.string().email().safeParse(e).success), {
    message: "Use full email addresses, separated by commas.",
  })
  .refine((value) => splitEmails(value).length <= MAX_CC_EMAILS_PER_DAY, {
    message: `Up to ${MAX_CC_EMAILS_PER_DAY} emails per day.`,
  });

const schema = z.object({ days: z.array(emailList).length(7) });
type FormValues = z.infer<typeof schema>;

/**
 * Lets operations choose who is CC'd on spot-check emails for each weekday, so each team
 * member gets the emails for the day they own. operations@ is always CC'd as well.
 */
export default function SpotCheckCcSettings() {
  const [loading, setLoading] = useState(true);
  const [sendingPreview, setSendingPreview] = useState(false);
  const form = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: { days: DAYS.map(() => "") },
  });

  useEffect(() => {
    getSpotCheckCcSettings()
      .then((rows) => {
        const byWeekday = new Map(rows.map((r) => [r.weekday, r.emails.join(", ")]));
        form.reset({ days: DAYS.map((d) => byWeekday.get(d.weekday) ?? "") });
      })
      .catch(() => toast.error("Couldn't load the spot-check CC settings."))
      .finally(() => setLoading(false));
  }, [form]);

  const onSubmit = async (values: FormValues) => {
    try {
      await updateSpotCheckCcSettings(
        DAYS.map((d, i) => ({ weekday: d.weekday, emails: splitEmails(values.days[i]) })),
      );
      form.reset(values);
      toast.success("Spot-check CC settings saved");
    } catch {
      toast.error("Couldn't save the CC settings. Please try again.");
    }
  };

  const sendPreviews = async () => {
    setSendingPreview(true);
    try {
      const { sent, to, error } = await sendSpotCheckPreviewEmails();
      if (error) toast.error(error);
      else toast.success(`Sent ${sent} preview emails to ${to}`);
    } catch {
      toast.error("Couldn't send the previews.");
    } finally {
      setSendingPreview(false);
    }
  };

  return (
    <Card className="w-full">
      <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-4 space-y-0">
        <div className="space-y-1.5">
          <CardTitle className="flex items-center gap-2 text-connect-me-blue-4">
            <Mail className="h-5 w-5" /> Spot-check CC by day
          </CardTitle>
          <CardDescription className="max-w-2xl">
            Every spot-check email CCs operations plus the people listed for the session&apos;s
            weekday (Eastern time). Use ConnectMe addresses: tutors and students can see the CC
            line.
          </CardDescription>
        </div>
        <Button variant="outline" onClick={sendPreviews} disabled={sendingPreview}>
          {sendingPreview ? (
            <Loader2 className="mr-2 h-4 w-4 animate-spin" />
          ) : (
            <Send className="mr-2 h-4 w-4" />
          )}
          Email me all 8 previews
        </Button>
      </CardHeader>
      <CardContent>
        {loading ? (
          <div className="flex h-32 items-center justify-center text-muted-foreground">
            <Loader2 className="h-5 w-5 animate-spin" />
          </div>
        ) : (
          <Form {...form}>
            <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-6">
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {DAYS.map((day, i) => (
                  <FormField
                    key={day.weekday}
                    control={form.control}
                    name={`days.${i}`}
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>{day.label}</FormLabel>
                        <FormControl>
                          <Input
                            placeholder={`${day.label.toLowerCase()}@connectmego.org`}
                            autoComplete="off"
                            {...field}
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                ))}
              </div>
              <div className="flex justify-end">
                <Button
                  type="submit"
                  disabled={form.formState.isSubmitting || !form.formState.isDirty}
                  className="bg-connect-me-blue-3 hover:bg-connect-me-blue-4"
                >
                  {form.formState.isSubmitting ? (
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  ) : null}
                  Save CC settings
                </Button>
              </div>
            </form>
          </Form>
        )}
      </CardContent>
    </Card>
  );
}
