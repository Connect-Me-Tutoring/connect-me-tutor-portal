import { useRef, useState } from "react";
import { Loader2 } from "lucide-react";

import {
  AlertDialogContent,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogDescription,
  AlertDialogCancel,
  AlertDialogFooter,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";

import { Label } from "@/components/ui/label";
import { Session } from "@/types";
import { Textarea } from "@/components/ui/textarea";
import { formatSessionDate } from "@/lib/utils";
import { useSessionTimeZone } from "@/lib/hooks/useSessionTimeZone";

interface CancellationFormProps {
  session: Session;
  /**
   * Resolve to false when the save failed: the dialog then stays open with the chosen
   * reason so the user can retry. Any other result (true or nothing) closes it.
   */
  handleStatusChange: (session: Session) => void | boolean | Promise<void | boolean>;
  onClose: () => void;
  actor?: "tutor" | "student";
}

type cancellationReasonType =
  | "Student cancelled with prior notice"
  | "Student Did Not Attend"
  | "Student did not attend without prior notice"
  | "I am cancelling with prior notice"
  | "Last Minute Emergency"
  | "Other"
  | null;

const NO_SHOW_REASON = "Student Did Not Attend";

const CancellationForm: React.FC<CancellationFormProps> = ({
  session,
  handleStatusChange,
  onClose,
  actor = "tutor",
}) => {
  const timeZone = useSessionTimeZone();
  const [otherReason, setOtherReason] = useState<string>("");
  const [cancellationReason, setCancellationReason] = useState<cancellationReasonType>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  // Closes the surrounding AlertDialog (controlled or not) once the save succeeds.
  const closeRef = useRef<HTMLButtonElement>(null);

  // A session that hasn't started yet can be cancelled but not marked as a no-show:
  // no-shows count toward tutoring hours.
  const hasStarted = new Date(session.date) <= new Date();

  const isCancellationOther = cancellationReason === "Other";
  const isCancellationStudentAbsentWithoutPriorNotice =
    cancellationReason === "Student Did Not Attend" ||
    cancellationReason === "Student did not attend without prior notice";

  // The reason is saved with the session and sent in the cancellation email, so require one.
  const canSubmit =
    actor === "student"
      ? otherReason.trim().length > 0
      : cancellationReason !== null && (!isCancellationOther || otherReason.trim().length > 0);

  const submitHint =
    actor === "student"
      ? "Enter a reason to submit."
      : cancellationReason === null
        ? "Choose a reason to submit."
        : "Describe the reason to submit.";

  const buildUpdatedSession = (): Session =>
    actor === "student"
      ? {
          ...session,
          status: "Cancelled" as Session["status"],
          session_exit_form: otherReason.trim(),
        }
      : {
          ...session,
          status: (isCancellationStudentAbsentWithoutPriorNotice && hasStarted
            ? "Student Did Not Attend"
            : "Cancelled") as Session["status"],
          session_exit_form: isCancellationOther
            ? "Other Reason: " + otherReason.trim()
            : cancellationReason || "",
        };

  const submit = async () => {
    if (!canSubmit || isSubmitting) return;
    setIsSubmitting(true);
    try {
      const result = await handleStatusChange(buildUpdatedSession());
      if (result === false) return;
      closeRef.current?.click();
      onClose();
    } finally {
      setIsSubmitting(false);
    }
  };

  // Undo works differently depending on what this does: only an upcoming cancellation goes
  // straight back to Active. A past one undoes into the Session Exit Form, and a no-show undo
  // expires after a while.
  const undoHint =
    actor === "student"
      ? "This action cannot be undone."
      : !hasStarted
        ? "If you change your mind, you can undo the cancellation from your dashboard."
        : isCancellationStudentAbsentWithoutPriorNotice
          ? "This marks the session as a no-show. If this was a mistake, undo it from your dashboard soon: the option expires."
          : "If this was a mistake, you can submit a Session Exit Form for it from your dashboard.";

  const otherPerson = actor === "student" ? session.tutor : session.student;
  const sessionDetails = (
    <>
      This will cancel your session with {otherPerson?.firstName} {otherPerson?.lastName} on{" "}
      {formatSessionDate(session.date, timeZone)}. {undoHint}
    </>
  );

  return (
    <AlertDialogContent
      // Keep the dialog up while saving; the result decides whether it closes.
      onEscapeKeyDown={(e) => {
        if (isSubmitting) e.preventDefault();
      }}
    >
      {actor === "student" ? (
        <AlertDialogHeader>
          <AlertDialogTitle>Cancel Session</AlertDialogTitle>
          <AlertDialogDescription>
            {sessionDetails} Please provide a short reason for cancelling this session.
          </AlertDialogDescription>
          <Textarea
            aria-label="Cancellation reason"
            placeholder="Write your cancellation reason here..."
            value={otherReason}
            onChange={(e) => setOtherReason(e.target.value)}
            disabled={isSubmitting}
          />
        </AlertDialogHeader>
      ) : (
        <AlertDialogHeader>
          <AlertDialogTitle>Cancel Session</AlertDialogTitle>
          <AlertDialogDescription>
            {sessionDetails} Please choose why this session is being cancelled.
          </AlertDialogDescription>

          <RadioGroup
            value={cancellationReason || ""}
            onValueChange={(value: string) =>
              setCancellationReason(value as cancellationReasonType)
            }
            disabled={isSubmitting}
          >
            <span className="space-x-2">
              <RadioGroupItem
                value="Student cancelled with prior notice"
                id="studentUnavailableWithPriorNotice"
              />
              <Label htmlFor="studentUnavailableWithPriorNotice">
                Student cancelled with prior notice
              </Label>
            </span>
            {hasStarted && (
              <span className="space-x-2">
                <RadioGroupItem value={NO_SHOW_REASON} id="studentUnavailableWithoutPriorNotice" />
                <Label htmlFor="studentUnavailableWithoutPriorNotice">{NO_SHOW_REASON}</Label>
              </span>
            )}
            <span className="space-x-2">
              <RadioGroupItem
                value="I am cancelling with prior notice"
                id="tutorCancelledWithPriorNotice"
              />
              <Label htmlFor="tutorCancelledWithPriorNotice">
                I am cancelling with prior notice
              </Label>
            </span>
            <span className="space-x-2">
              <RadioGroupItem value="Last Minute Emergency" id="emergency" />
              <Label htmlFor="emergency">Last Minute Emergency</Label>
            </span>
            <span className="space-x-2">
              <RadioGroupItem value="Other" id="other" />
              <Label htmlFor="other">Other</Label>
            </span>
          </RadioGroup>
          <Textarea
            aria-label="Other cancellation reason"
            placeholder="Write here..."
            value={otherReason}
            onChange={(e) => setOtherReason(e.target.value)}
            className={isCancellationOther ? "" : "hidden"}
            disabled={isSubmitting}
          />
        </AlertDialogHeader>
      )}
      {!canSubmit && (
        <p className="text-sm text-muted-foreground sm:text-right" role="status">
          {submitHint}
        </p>
      )}
      <AlertDialogFooter>
        {/* Never disabled, so a successful save can always close the dialog through it. Rendered
            before "Back": Radix focuses the last-mounted Cancel on open, which must be "Back". */}
        <AlertDialogCancel ref={closeRef} className="hidden" tabIndex={-1} aria-hidden />
        <AlertDialogCancel disabled={isSubmitting}>Back</AlertDialogCancel>
        <Button disabled={!canSubmit || isSubmitting} onClick={submit}>
          {isSubmitting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
          {isSubmitting ? "Submitting..." : "Submit"}
        </Button>
      </AlertDialogFooter>
    </AlertDialogContent>
  );
};
export default CancellationForm;
