"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { usePathname } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { toast } from "react-hot-toast";
import { getErrorMessage } from "@/lib/utils/error";
import { AlertTriangle, CheckCircle2, ExternalLink } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  SERIOUS_INCIDENT_FORM_URL,
  TICKET_CATEGORIES,
  TICKET_URGENCIES,
  ticketFormSchema,
  type TicketFormValues,
} from "@/constants/tickets";
import { submitTicket } from "@/lib/actions/ticket/server.actions";

interface ReportIssueDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export default function ReportIssueDialog({ open, onOpenChange }: ReportIssueDialogProps) {
  const t = useTranslations("common.support");
  const label = useTranslations("adminOps.ticketLabels");
  const pathname = usePathname();
  const [submittedTicketId, setSubmittedTicketId] = useState<string | null>(null);

  const form = useForm<TicketFormValues>({
    resolver: zodResolver(ticketFormSchema),
    defaultValues: {
      category: undefined,
      urgency: "low",
      subject: "",
      description: "",
      pageUrl: pathname,
    },
  });

  // Reset each time the dialog opens so it reflects the current page and profile.
  useEffect(() => {
    if (open) {
      setSubmittedTicketId(null);
      form.reset({
        category: undefined,
        urgency: "low",
        subject: "",
        description: "",
        pageUrl: pathname,
      });
    }
  }, [open, pathname, form]);

  const onSubmit = async (values: TicketFormValues) => {
    try {
      const result = await submitTicket(values);
      if (!result.ok) {
        toast.error(getErrorMessage(result.error, t("error")));
        return;
      }
      setSubmittedTicketId(result.ticketId);
    } catch (error) {
      console.error("Unable to submit ticket", error);
      toast.error(t("error"));
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
        {submittedTicketId ? (
          <div className="flex flex-col items-center gap-3 py-6 text-center">
            <CheckCircle2 className="h-10 w-10 text-green-600" />
            <DialogTitle>{t("submitted")}</DialogTitle>
            <DialogDescription>
              {t("confirmation")}
              <br />
              <span className="text-xs">
                {t("reference", { id: submittedTicketId.slice(0, 8) })}
              </span>
            </DialogDescription>
            <Button className="mt-2" onClick={() => onOpenChange(false)}>
              {t("close")}
            </Button>
          </div>
        ) : (
          <>
            <DialogHeader>
              <DialogTitle>{t("title")}</DialogTitle>
              <DialogDescription>{t("description")}</DialogDescription>
            </DialogHeader>

            <Alert variant="destructive">
              <AlertTriangle className="h-4 w-4" />
              <AlertTitle>{t("seriousTitle")}</AlertTitle>
              <AlertDescription>
                {t.rich("seriousDescription", {
                  link: (chunks) => (
                    <a
                      href={SERIOUS_INCIDENT_FORM_URL}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 font-medium underline"
                    >
                      {chunks}
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  ),
                })}
              </AlertDescription>
            </Alert>

            <Form {...form}>
              <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-5">
                <FormField
                  control={form.control}
                  name="category"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>{t("category")}</FormLabel>
                      <Select onValueChange={field.onChange} value={field.value ?? ""}>
                        <FormControl>
                          <SelectTrigger>
                            <SelectValue placeholder={t("chooseCategory")} />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          {TICKET_CATEGORIES.map((category) => (
                            <SelectItem key={category} value={category}>
                              {label(`category.${category}`)}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <FormField
                  control={form.control}
                  name="urgency"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>{t("urgency")}</FormLabel>
                      <FormControl>
                        <RadioGroup
                          onValueChange={field.onChange}
                          value={field.value}
                          className="gap-3"
                        >
                          {TICKET_URGENCIES.map((urgency) => (
                            <FormItem key={urgency} className="flex items-start gap-3 space-y-0">
                              <FormControl>
                                <RadioGroupItem value={urgency} className="mt-0.5" />
                              </FormControl>
                              <FormLabel className="font-normal leading-snug">
                                <span className="font-medium">{label(`urgency.${urgency}`)}</span>{" "}
                                <span className="text-muted-foreground">
                                  — {t(`urgencyDescriptions.${urgency}`)}
                                </span>
                              </FormLabel>
                            </FormItem>
                          ))}
                        </RadioGroup>
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <FormField
                  control={form.control}
                  name="subject"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>{t("subject")}</FormLabel>
                      <FormControl>
                        <Input placeholder={t("subjectPlaceholder")} {...field} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <FormField
                  control={form.control}
                  name="description"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>{t("details")}</FormLabel>
                      <FormControl>
                        <Textarea rows={5} placeholder={t("detailsPlaceholder")} {...field} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <DialogFooter className="gap-2">
                  <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
                    {t("cancel")}
                  </Button>
                  <Button type="submit" disabled={form.formState.isSubmitting}>
                    {form.formState.isSubmitting ? t("submitting") : t("submit")}
                  </Button>
                </DialogFooter>
              </form>
            </Form>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
