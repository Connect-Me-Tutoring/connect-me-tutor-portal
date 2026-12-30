import React, { useEffect, useRef, useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import { Loader2 } from "lucide-react";
import toast from "react-hot-toast";
import { Dialog, DialogContent, DialogTitle, DialogHeader } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Session } from "@/types";
import { HoverCard, HoverCardContent, HoverCardTrigger } from "@/components/ui/hover-card";
import { AlertDialog, AlertDialogTrigger } from "@/components/ui/alert-dialog";
import { addHours, isAfter, parseISO, differenceInCalendarDays } from "date-fns";
import { formatInTimeZone } from "date-fns-tz";
import { EASTERN_TIMEZONE } from "@/lib/utils/timezone";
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
import { CATEGORY_LABELS, MAX_CONCERN_LENGTH, SESSION_SUBJECTS } from "@/constants/sessionExitForm";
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

/**
 * Calendar day in Eastern time, the zone the deadline copy is written in. Counting days in one
 * fixed zone keeps the server render and every browser on the same label (no hydration mismatch).
 */
const easternDay = (date: Date) => parseISO(formatInTimeZone(date, EASTERN_TIMEZONE, "yyyy-MM-dd"));

const sessionExitFormDeadline = (currSession: Session) => {
  // 48 hours as a fixed span (not 2 local days), matching markUnconfirmedSEFCron across DST.
  const deadlineDate = addHours(new Date(currSession.date), 48);
  const daysUntilDeadline = differenceInCalendarDays(
    easternDay(deadlineDate),
    easternDay(new Date()),
  );

  let urgencyClass = "";
  let deadlineText = ""; //

  if (currSession.status === "Complete") {
    urgencyClass = "bg-green-500 text-white hover:bg-green-600 border-green-500";
    deadlineText = "SEF Submitted";
  } else if (currSession.status === "Unconfirmed" || daysUntilDeadline < 0) {
    urgencyClass = "bg-gray-400 text-white hover:bg-gray-500 border-gray-400";
    deadlineText = "Submit overdue SEF";
  } else if (daysUntilDeadline === 0) {
    urgencyClass = "bg-red-500 text-white hover:bg-red-600 border-red-500";
    deadlineText = "SEF Due TODAY by 11:59pm EST";
  } else if (daysUntilDeadline === 1) {
    urgencyClass = "bg-orange-500 text-white hover:bg-orange-600 border-orange-500";
    deadlineText = `SEF Due Tomorrow`;
  } else if (daysUntilDeadline <= 2) {
    urgencyClass = "bg-yellow-500 text-white hover:bg-yellow-600 border-yellow-500";
    deadlineText = `SEF Due in ${daysUntilDeadline} days`;
  } else {
    urgencyClass = "bg-gray-100 text-gray-700 hover:bg-gray-200 border-gray-200";
    deadlineText = `SEF Due ${formatInTimeZone(deadlineDate, EASTERN_TIMEZONE, "MM/dd")}`;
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
const notSubmittableReason = (session: Session) =>
  hasSessionStarted(session)
    ? "This session is no longer active, so a Session Exit Form can't be submitted."
    : "The Session Exit Form opens once your session has started.";

export const SessionExitFormTrigger = ({ currSession }: { currSession: Session }) => {
  const TC = useDashboardContext();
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
          {sessionExitFormDeadline(currSession).deadlineText}
        </Button>
      </HoverCardTrigger>
      <HoverCardContent>
        <div className="space-y-1 text-sm">
          <p className="font-medium">Submit by 11:59pm EST</p>
          <p className="text-muted-foreground">
            Session Exit Form will be available after your session
          </p>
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
      setSubmitError(
        "We couldn't save your Session Exit Form. Your notes are still here. Please try again.",
      );
    } finally {
      submittingRef.current = false;
      setIsSubmitting(false);
    }
  };

  const onSubmitClick = () => {
    if (submittingRef.current) return;
    const session = TC.selectedSession;
    if (!session || !canCompleteSessionExitForm(session)) {
      setSubmitError(
        session
          ? notSubmittableReason(session)
          : "Something went wrong opening this form. Please close it and try again.",
      );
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
            Session Exit Form
            <AlertDialog>
              <AlertDialogTrigger asChild>
                <Button variant="outline" disabled={isSubmitting}>
                  The session did not happen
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
                    I have a question or a concern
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
                    !values.isQuestionOrConcern || !!value || "Please select an issue category.",
                }}
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>
                      Issue Category <span className="text-destructive">*</span>
                    </FormLabel>
                    <Select
                      name={field.name}
                      disabled={isSubmitting}
                      value={field.value}
                      onValueChange={field.onChange}
                    >
                      <FormControl>
                        <SelectTrigger ref={field.ref} onBlur={field.onBlur} aria-required="true">
                          <SelectValue placeholder="Select a category..." />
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
              rules={{ required: "Please select a subject." }}
              render={({ field }) => (
                <FormItem>
                  <FormLabel>
                    Subject <span className="text-destructive">*</span>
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
                        <SelectValue placeholder="Select a subject..." />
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
                validate: (value, values) => {
                  const length = value.trim().length;
                  if (!values.isQuestionOrConcern) {
                    return length > 0 || "Please describe what you covered in this session.";
                  }
                  if (length === 0) return "Please describe your question or concern.";
                  return (
                    length <= MAX_CONCERN_LENGTH ||
                    `Please keep your question or concern under ${MAX_CONCERN_LENGTH.toLocaleString("en-US")} characters.`
                  );
                },
              }}
              render={({ field }) => (
                <FormItem>
                  <FormLabel>
                    {isQuestionOrConcern ? "Question or concern" : "Session notes"}{" "}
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
                          ? "What is your question or concern?"
                          : "In 2-4 sentences, What did you cover during your session?"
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
                    values.isQuestionOrConcern ||
                    value ||
                    "Please confirm your student knows about your next class.",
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
                        <span className="text-destructive">*</span> My student knows about our next
                        class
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
              Saving…
            </>
          ) : (
            "Submit"
          )}
        </Button>
      </DialogContent>
    </Dialog>
  );
};

export default SessionExitForm;
