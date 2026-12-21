import React, { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { useForm, useWatch } from "react-hook-form";
import { Loader2 } from "lucide-react";
import toast from "react-hot-toast";
import { Dialog, DialogContent, DialogTitle, DialogHeader } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Session } from "@/types";
import { HoverCard, HoverCardContent, HoverCardTrigger } from "@/components/ui/hover-card";
import { AlertDialog, AlertDialogTrigger } from "@/components/ui/alert-dialog";
import { addDays, isAfter, parseISO, differenceInDays, isToday, isTomorrow } from "date-fns";
import { Checkbox } from "@/components/ui/checkbox";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import CancellationForm from "./CancellationForm";
import { useDashboardContext } from "@/lib/contexts/dashboardContext";
import { CATEGORY_LABELS, SESSION_SUBJECTS } from "@/constants/sessionExitForm";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import { CONCERN_NOT_SENT_MESSAGE, type SessionExitFormOutcome } from "@/lib/session-exit-form";

interface SessionExitFormProps {
  currSession: Session;
  handleSessionComplete: (
    session: Session,
    notes: string,
    isQuestionOrConcern: boolean,
    isFirstSession: boolean,
    subject: string,
    category?: string,
  ) => Promise<SessionExitFormOutcome>;
  handleStatusChange: (session: Session) => void;
  actor?: "tutor" | "student";
}

interface SessionExitFormValues {
  subject: string;
  isQuestionOrConcern: boolean;
  category: string;
  notes: string;
  nextClassConfirmed: boolean;
}

const calculateDeadline = (sessionDate: Date) => {
  const deadlineDate = addDays(sessionDate, 2);
  const month: string = String(deadlineDate.getMonth() + 1).padStart(2, "0");
  const day: string = String(deadlineDate.getDate()).padStart(2, "0");

  const mmdd: string = `${month}/${day}`;
  return mmdd;
};

type SessionExitT = ReturnType<typeof useTranslations>;

const sessionExitFormDeadline = (currSession: Session, t: SessionExitT) => {
  const date = new Date(currSession.date);
  const deadlineDate = addDays(date, 2);
  const daysUntilDeadline = differenceInDays(deadlineDate, new Date());

  let urgencyClass = "";
  let deadlineText = ""; //

  if (currSession.status === "Complete") {
    urgencyClass = "bg-green-500 text-white hover:bg-green-600 border-green-500";
    deadlineText = t("deadline.submitted");
  } else if (currSession.status === "Unconfirmed" || daysUntilDeadline < 0) {
    urgencyClass = "bg-gray-400 text-white hover:bg-gray-500 border-gray-400";
    deadlineText = t("deadline.overdue");
  } else if (isToday(deadlineDate) || daysUntilDeadline === 0) {
    urgencyClass = "bg-red-500 text-white hover:bg-red-600 border-red-500";
    deadlineText = t("deadline.dueToday");
  } else if (isTomorrow(deadlineDate) || daysUntilDeadline === 1) {
    urgencyClass = "bg-orange-500 text-white hover:bg-orange-600 border-orange-500";
    deadlineText = t("deadline.dueTomorrow");
  } else if (daysUntilDeadline <= 2) {
    urgencyClass = "bg-yellow-500 text-white hover:bg-yellow-600 border-yellow-500";
    deadlineText = t("deadline.dueInDays", { days: daysUntilDeadline });
  } else {
    urgencyClass = "bg-gray-100 text-gray-700 hover:bg-gray-200 border-gray-200";
    deadlineText = t("deadline.dueOn", { date: calculateDeadline(date) });
  }

  return { urgencyClass, deadlineText };
};

const hasSessionStarted = (session: Session) => !isAfter(parseISO(session.date), Date.now());

/** Whether the table trigger can open the form: sessions that still need an exit form. */
const canSubmitSessionExitForm = (session: Session) =>
  hasSessionStarted(session) && ["Active", "Unconfirmed"].includes(session.status);

/**
 * Whether an open form can be submitted. Adds past Cancelled sessions, which the dashboard
 * opens when a tutor undoes a cancellation whose time has passed; the server applies the same
 * rule (submitSessionExitForm) and stays authoritative.
 */
const canCompleteSessionExitForm = (session: Session) =>
  hasSessionStarted(session) && ["Active", "Unconfirmed", "Cancelled"].includes(session.status);

/** Why an open form can't be submitted, so the tutor is never left with a dead button. */
const notSubmittableReason = (session: Session, t: SessionExitT) =>
  hasSessionStarted(session) ? t("errors.noLongerActive") : t("errors.notStartedYet");

export const SessionExitFormTrigger = ({ currSession }: { currSession: Session }) => {
  const TC = useDashboardContext();
  const t = useTranslations("tutorSessions.forms.sessionExit");
  return (
    <HoverCard>
      <HoverCardTrigger asChild>
        <Button
          variant="outline"
          disabled={!canSubmitSessionExitForm(currSession)}
          onClick={() => {
            TC.setSelectedSession(currSession);
            TC.setIsSessionExitFormOpen(true);
          }}
          className=""
        >
          {sessionExitFormDeadline(currSession, t).deadlineText}
        </Button>
      </HoverCardTrigger>
      <HoverCardContent>
        <div className="space-y-1 text-sm">
          <p className="font-medium">{t("submitByLabel")}</p>
          <p className="text-muted-foreground">{t("availabilityHint")}</p>
        </div>
      </HoverCardContent>
    </HoverCard>
  );
};

const SessionExitForm = ({
  currSession,
  handleSessionComplete,
  handleStatusChange,
  actor = "tutor",
}: SessionExitFormProps) => {
  const TC = useDashboardContext();
  const t = useTranslations("tutorSessions.forms.sessionExit");

  // Notes and the next-class confirmation live in the dashboard context (the dashboard clears
  // them after a save); the form mirrors them so every field is validated the same way.
  const form = useForm<SessionExitFormValues>({
    defaultValues: {
      subject: "",
      isQuestionOrConcern: false,
      category: "",
      notes: TC.notes,
      nextClassConfirmed: TC.nextClassConfirmed,
    },
  });
  const isQuestionOrConcern = useWatch({ control: form.control, name: "isQuestionOrConcern" });
  const [isFirstSession, setIsFirstSession] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  // State updates don't land until the next render, so two clicks in the same frame would both
  // see isSubmitting === false. The ref flips synchronously and closes that gap.
  const submittingRef = useRef(false);

  useEffect(() => {
    if (form.getValues("notes") !== TC.notes) form.setValue("notes", TC.notes);
  }, [form, TC.notes]);
  useEffect(() => {
    if (form.getValues("nextClassConfirmed") !== TC.nextClassConfirmed) {
      form.setValue("nextClassConfirmed", TC.nextClassConfirmed);
    }
  }, [form, TC.nextClassConfirmed]);

  const resetLocalFormState = () => {
    form.reset({
      subject: "",
      isQuestionOrConcern: false,
      category: "",
      notes: TC.notes,
      nextClassConfirmed: TC.nextClassConfirmed,
    });
    setIsFirstSession(false);
    setSubmitError(null);
  };

  const submitValidForm = async (values: SessionExitFormValues) => {
    const session = TC.selectedSession;
    if (submittingRef.current || !session) return;
    submittingRef.current = true;
    setIsSubmitting(true);
    setSubmitError(null);
    try {
      const outcome: SessionExitFormOutcome = await handleSessionComplete(
        session,
        values.notes,
        values.isQuestionOrConcern,
        isFirstSession,
        values.subject,
        values.isQuestionOrConcern ? values.category : "",
      );
      if (outcome.ok) {
        // The handler has closed the dialog and cleared the shared fields.
        form.reset({
          subject: "",
          isQuestionOrConcern: false,
          category: "",
          notes: "",
          nextClassConfirmed: false,
        });
        setIsFirstSession(false);
        setSubmitError(null);
        if (outcome.concernNotSent) {
          toast.error(CONCERN_NOT_SENT_MESSAGE, { duration: 15000 });
        }
      } else {
        // Keep the dialog open with everything the user typed; show one error.
        setSubmitError(outcome.error);
      }
    } catch (error) {
      console.error("Session Exit Form submit failed", error);
      setSubmitError(t("errors.saveFailed"));
    } finally {
      submittingRef.current = false;
      setIsSubmitting(false);
    }
  };

  const onSubmitClick = () => {
    if (submittingRef.current) return;
    const session = TC.selectedSession;
    if (!session || !canCompleteSessionExitForm(session)) {
      setSubmitError(session ? notSubmittableReason(session, t) : t("errors.openFailed"));
      return;
    }
    setSubmitError(null);
    // Validation shows a message next to every missing field.
    void form.handleSubmit(submitValidForm)();
  };

  const isThisSessionOpen = TC.isSessionExitFormOpen && TC.selectedSession?.id === currSession.id;

  return (
    <Dialog
      open={isThisSessionOpen}
      onOpenChange={(open) => {
        // Don't let the dialog be dismissed mid-save; the result would land on a closed form.
        if (!open && submittingRef.current) return;
        TC.setIsSessionExitFormOpen(open);
        if (!open) {
          resetLocalFormState();
        }
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle className="flex items-center justify-between">
            {t("dialogTitle")}
            <AlertDialog>
              <AlertDialogTrigger asChild>
                <Button variant="outline" disabled={isSubmitting}>
                  {t("sessionDidNotHappen")}
                </Button>
              </AlertDialogTrigger>
              {TC.selectedSession ? (
                <CancellationForm
                  session={TC.selectedSession}
                  handleStatusChange={handleStatusChange}
                  onClose={() => {
                    TC.setIsSessionExitFormOpen(false);
                    resetLocalFormState();
                  }}
                  actor={actor}
                />
              ) : (
                ""
              )}
            </AlertDialog>
          </DialogTitle>
        </DialogHeader>

        <Form {...form}>
          <div className="space-y-4">
            <FormField
              control={form.control}
              name="isQuestionOrConcern"
              render={({ field }) => (
                <FormItem className="flex items-center space-x-2 space-y-0">
                  <FormControl>
                    <Checkbox
                      ref={field.ref}
                      disabled={isSubmitting}
                      checked={field.value}
                      onCheckedChange={(checked) => {
                        const isChecked = checked === true;
                        field.onChange(isChecked);
                        if (!isChecked) form.setValue("category", "");
                        form.clearErrors(["category", "nextClassConfirmed"]);
                      }}
                    />
                  </FormControl>
                  <FormLabel className="text-sm font-medium">
                    {t("questionOrConcernLabel")}
                  </FormLabel>
                </FormItem>
              )}
            />

            {isQuestionOrConcern && (
              <FormField
                control={form.control}
                name="category"
                rules={{
                  validate: (value, values) =>
                    !values.isQuestionOrConcern || !!value || t("errors.categoryRequired"),
                }}
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>
                      {t("issueCategoryLabel")} <span className="text-destructive">*</span>
                    </FormLabel>
                    <Select
                      name={field.name}
                      disabled={isSubmitting}
                      value={field.value}
                      onValueChange={field.onChange}
                    >
                      <FormControl>
                        <SelectTrigger ref={field.ref} onBlur={field.onBlur} aria-required="true">
                          <SelectValue placeholder={t("selectCategoryPlaceholder")} />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        {Object.entries(CATEGORY_LABELS).map(([value, label]) => (
                          <SelectItem key={value} value={value}>
                            {label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <FormMessage />
                  </FormItem>
                )}
              />
            )}

            <FormField
              control={form.control}
              name="subject"
              rules={{ required: t("errors.subjectRequired") }}
              render={({ field }) => (
                <FormItem>
                  <FormLabel>
                    {t("subjectLabel")} <span className="text-destructive">*</span>
                  </FormLabel>
                  <Select
                    name={field.name}
                    disabled={isSubmitting}
                    value={field.value}
                    onValueChange={field.onChange}
                    required
                  >
                    <FormControl>
                      <SelectTrigger ref={field.ref} onBlur={field.onBlur} aria-required="true">
                        <SelectValue placeholder={t("selectSubjectPlaceholder")} />
                      </SelectTrigger>
                    </FormControl>
                    <SelectContent>
                      {SESSION_SUBJECTS.map((option) => (
                        <SelectItem key={option} value={option}>
                          {option}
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
              name="notes"
              rules={{
                validate: (value, values) =>
                  !!value.trim() ||
                  (values.isQuestionOrConcern
                    ? t("errors.questionRequired")
                    : t("errors.notesRequired")),
              }}
              render={({ field }) => (
                <FormItem>
                  <FormLabel>
                    {isQuestionOrConcern ? t("questionLabel") : t("notesLabel")}{" "}
                    <span className="text-destructive">*</span>
                  </FormLabel>
                  <FormControl>
                    <Textarea
                      ref={field.ref}
                      name={field.name}
                      onBlur={field.onBlur}
                      disabled={isSubmitting}
                      value={field.value}
                      onChange={(e) => {
                        field.onChange(e.target.value);
                        TC.setNotes(e.target.value);
                      }}
                      aria-required="true"
                      placeholder={
                        isQuestionOrConcern
                          ? t("notesPlaceholderQuestion")
                          : t("notesPlaceholderDefault")
                      }
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />

            {!isQuestionOrConcern && (
              <FormField
                control={form.control}
                name="nextClassConfirmed"
                rules={{
                  validate: (value, values) =>
                    values.isQuestionOrConcern || value || t("errors.nextClassRequired"),
                }}
                render={({ field }) => (
                  <FormItem>
                    <div className="flex items-center space-x-2">
                      <FormControl>
                        <Checkbox
                          ref={field.ref}
                          disabled={isSubmitting}
                          checked={field.value}
                          onCheckedChange={(checked) => {
                            field.onChange(checked === true);
                            TC.setNextClassConfirmed(checked === true);
                          }}
                          aria-required="true"
                        />
                      </FormControl>
                      <FormLabel className="text-sm font-medium">
                        <span className="text-destructive">*</span> {t("nextClassConfirmedLabel")}
                      </FormLabel>
                    </div>
                    <FormMessage />
                  </FormItem>
                )}
              />
            )}
          </div>
        </Form>

        {submitError && (
          <p role="alert" className="text-sm text-destructive">
            {submitError}
          </p>
        )}
        <Button onClick={onSubmitClick} aria-busy={isSubmitting} disabled={isSubmitting}>
          {isSubmitting ? (
            <>
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              {t("saving")}
            </>
          ) : (
            t("submit")
          )}
        </Button>
      </DialogContent>
    </Dialog>
  );
};

export default SessionExitForm;
