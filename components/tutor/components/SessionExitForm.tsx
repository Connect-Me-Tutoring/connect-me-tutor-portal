import React, { useRef, useState } from "react";
import { useForm } from "react-hook-form";
import { Loader2 } from "lucide-react";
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
import type { SessionExitFormOutcome } from "@/lib/session-exit-form";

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

const calculateDeadline = (sessionDate: Date) => {
  // Tutors have two calendar days after a session to complete its exit form.
  const deadlineDate = addDays(sessionDate, 2);
  const month: string = String(deadlineDate.getMonth() + 1).padStart(2, "0");
  const day: string = String(deadlineDate.getDate()).padStart(2, "0");

  const mmdd: string = `${month}/${day}`;
  return mmdd;
};

const sessionExitFormDeadline = (currSession: Session) => {
  // Select the urgency label from both the session state and time remaining.
  const date = new Date(currSession.date);
  const deadlineDate = addDays(date, 2);
  const daysUntilDeadline = differenceInDays(deadlineDate, new Date());

  let urgencyClass = "";
  let deadlineText = ""; //

  if (currSession.status === "Complete") {
    urgencyClass = "bg-green-500 text-white hover:bg-green-600 border-green-500";
    deadlineText = "SEF Submitted";
  } else if (currSession.status === "Unconfirmed" || daysUntilDeadline < 0) {
    urgencyClass = "bg-gray-400 text-white hover:bg-gray-500 border-gray-400";
    deadlineText = "Submit overdue SEF";
  } else if (isToday(deadlineDate) || daysUntilDeadline === 0) {
    urgencyClass = "bg-red-500 text-white hover:bg-red-600 border-red-500";
    deadlineText = "SEF Due TODAY by 11:59pm EST";
  } else if (isTomorrow(deadlineDate) || daysUntilDeadline === 1) {
    urgencyClass = "bg-orange-500 text-white hover:bg-orange-600 border-orange-500";
    deadlineText = `SEF Due Tomorrow`;
  } else if (daysUntilDeadline <= 2) {
    urgencyClass = "bg-yellow-500 text-white hover:bg-yellow-600 border-yellow-500";
    deadlineText = `SEF Due in ${daysUntilDeadline} days`;
  } else {
    urgencyClass = "bg-gray-100 text-gray-700 hover:bg-gray-200 border-gray-200";
    deadlineText = `SEF Due ${calculateDeadline(date)}`;
  }

  return { urgencyClass, deadlineText };
};

// Only past sessions that are not already complete can receive an exit-form submission.
const canSubmitSessionExitForm = (session: Session) =>
  !isAfter(parseISO(session.date), Date.now()) &&
  ["Active", "Unconfirmed"].includes(session.status);

export const SessionExitFormTrigger = ({ currSession }: { currSession: Session }) => {
  // Opening the form records the selected session in shared dashboard state.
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
  // Local fields remain isolated until the shared submission flow confirms success.
  const TC = useDashboardContext();

  const form = useForm<{ subject: string }>({ defaultValues: { subject: "" } });
  const subject = form.watch("subject");
  const [isFirstSession, setIsFirstSession] = useState(false);
  const [isQuestionOrConcern, setIsQuestionOrConcern] = useState(false);
  const [category, setCategory] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  // State updates don't land until the next render, so two clicks in the same frame would both
  // see isSubmitting === false. The ref flips synchronously and closes that gap.
  const submittingRef = useRef(false);

  const resetLocalFormState = () => {
    // Never carry optional notes or flags from one session into the next dialog.
    form.reset();
    setIsQuestionOrConcern(false);
    setCategory("");
    setIsFirstSession(false);
    setSubmitError(null);
  };

  const handleSubmit = async () => {
    // The synchronous ref closes the gap before React renders the disabled submit state.
    if (
      submittingRef.current ||
      !TC.selectedSession ||
      !canSubmitSessionExitForm(TC.selectedSession)
    )
      return;
    submittingRef.current = true;
    setIsSubmitting(true);
    setSubmitError(null);
    try {
      const outcome: SessionExitFormOutcome = await handleSessionComplete(
        TC.selectedSession,
        TC.notes,
        isQuestionOrConcern,
        isFirstSession,
        subject,
        category,
      );
      if (outcome.ok) {
        // The handler has closed the dialog and cleared the shared fields.
        resetLocalFormState();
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

        <div className="flex items-center space-x-2">
          <Checkbox
            id="question-or-concern"
            disabled={isSubmitting}
            checked={isQuestionOrConcern}
            onCheckedChange={(checked) => {
              const isChecked = checked === true;
              setIsQuestionOrConcern(isChecked);
              if (!isChecked) setCategory("");
            }}
          />
          <label htmlFor="question-or-concern" className="text-sm font-medium">
            I have a question or a concern
          </label>
        </div>
        {isQuestionOrConcern && (
          <div className="flex flex-col space-y-1.5">
            <label htmlFor="category" className="text-sm font-medium">
              Issue Category <span className="text-red-500">*</span>
            </label>
            <Select disabled={isSubmitting} value={category} onValueChange={setCategory}>
              <SelectTrigger id="category">
                <SelectValue placeholder="Select a category..." />
              </SelectTrigger>
              <SelectContent>
                {Object.entries(CATEGORY_LABELS).map(([value, label]) => (
                  <SelectItem key={value} value={value}>
                    {label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        )}

        <Form {...form}>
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
        </Form>

        <Textarea
          disabled={isSubmitting}
          value={TC.notes}
          onChange={(e) => TC.setNotes(e.target.value)}
          placeholder={
            isQuestionOrConcern
              ? "What is your question or concern?"
              : "In 2-4 sentences, What did you cover during your session?"
          }
        />
        <div className={isQuestionOrConcern ? "hidden" : ""}>
          {" "}
          <div className="flex items-center space-x-2">
            <Checkbox
              id="next-class"
              disabled={isSubmitting}
              checked={TC.nextClassConfirmed}
              onCheckedChange={(checked) => TC.setNextClassConfirmed(checked === true)}
            />
            <label htmlFor="next-class" className="text-sm font-medium flex">
              <div className="text-red-500">*</div> My student knows about our next class
            </label>
          </div>
        </div>
        {submitError && (
          <p role="alert" className="text-sm text-red-600">
            {submitError}
          </p>
        )}
        <Button
          onClick={form.handleSubmit(handleSubmit)}
          aria-busy={isSubmitting}
          disabled={
            isSubmitting ||
            !canSubmitSessionExitForm(currSession) ||
            !TC.notes.trim() ||
            !subject ||
            (!TC.nextClassConfirmed && !isQuestionOrConcern) ||
            (isQuestionOrConcern && !category)
          }
        >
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
