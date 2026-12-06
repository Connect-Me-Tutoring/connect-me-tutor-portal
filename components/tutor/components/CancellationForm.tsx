import { useState } from "react";

import {
  AlertDialogContent,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogDescription,
  AlertDialogCancel,
  AlertDialogFooter,
  AlertDialogAction,
} from "@/components/ui/alert-dialog";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";

import { Label } from "@/components/ui/label";
import { Session } from "@/types";
import { Textarea } from "@/components/ui/textarea";
import { formatSessionDate } from "@/lib/utils";

interface CancellationFormProps {
  session: Session;
  handleStatusChange: (session: Session) => void;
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
  const [otherReason, setOtherReason] = useState<string>("");
  const [cancellationReason, setCancellationReason] = useState<cancellationReasonType>(null);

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

  const otherPerson = actor === "student" ? session.tutor : session.student;
  const sessionDetails = (
    <>
      This will cancel your session with {otherPerson?.firstName} {otherPerson?.lastName} on{" "}
      {formatSessionDate(session.date)}. This action cannot be undone.
    </>
  );

  return (
    <AlertDialogContent>
      {actor === "student" ? (
        <>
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
            />
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Back</AlertDialogCancel>
            <AlertDialogAction
              disabled={!canSubmit}
              onClick={() => {
                const updatedSession: Session = {
                  ...session,
                  status: "Cancelled" as Session["status"],
                  session_exit_form: otherReason.trim(),
                };
                handleStatusChange(updatedSession);
                onClose();
              }}
            >
              Submit
            </AlertDialogAction>
          </AlertDialogFooter>
        </>
      ) : (
        <>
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
                  <RadioGroupItem
                    value={NO_SHOW_REASON}
                    id="studentUnavailableWithoutPriorNotice"
                  />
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
            />
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Back</AlertDialogCancel>
            <AlertDialogAction
              disabled={!canSubmit}
              onClick={() => {
                const updatedSession: Session = {
                  ...session,
                  status: (isCancellationStudentAbsentWithoutPriorNotice && hasStarted
                    ? "Student Did Not Attend"
                    : "Cancelled") as Session["status"],
                  session_exit_form: isCancellationOther
                    ? "Other Reason: " + otherReason.trim()
                    : cancellationReason || "",
                };
                handleStatusChange(updatedSession);
                onClose();
              }}
            >
              Submit
            </AlertDialogAction>
          </AlertDialogFooter>
        </>
      )}
    </AlertDialogContent>
  );
};
export default CancellationForm;
