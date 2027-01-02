"use client";
import { formatInTimeZone } from "date-fns-tz";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import type { EnrollmentScheduleChange } from "@/lib/actions/enrollment/server.actions";
import { EASTERN_TIMEZONE } from "@/lib/utils/timezone";

interface ScheduleChangeConfirmationProps {
  /** The change to confirm; the dialog is open while this is set. */
  change: EnrollmentScheduleChange | null;
  context: "admin" | "tutor";
  onCancel: () => void;
  onConfirm: () => void;
}

const formatSession = (date: string) =>
  formatInTimeZone(date, EASTERN_TIMEZONE, "EEE, MMM d, h:mm a");

/** Asks before saving a new regular time, which is easy to mistake for moving one session. */
export default function ScheduleChangeConfirmation({
  change,
  context,
  onCancel,
  onConfirm,
}: ScheduleChangeConfirmationProps) {
  // A paused enrollment, for one, can still have sessions on the calendar that move.
  const movesWithoutEmail =
    change !== null && !change.emailsFamily && (!change.sessions || change.sessions.length > 0);

  return (
    <AlertDialog open={change !== null} onOpenChange={(open) => !open && onCancel()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Change the time for every session?</AlertDialogTitle>
          <AlertDialogDescription>
            This changes the regular schedule, not just one session.
            {change?.emailsFamily && " We'll email the family the new time."}
          </AlertDialogDescription>
        </AlertDialogHeader>

        {change && (
          <div className="space-y-4 text-sm">
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 rounded-lg border bg-muted/50 p-3">
              <dt className="text-muted-foreground">Now</dt>
              <dd>{change.from}</dd>
              <dt className="text-muted-foreground">New</dt>
              <dd className="font-semibold">{change.to}</dd>
            </dl>

            {change.sessions === null && (
              <p>Upcoming sessions at the regular time will move too.</p>
            )}
            {change.sessions && change.sessions.length > 0 && (
              <div>
                <p className="font-medium">Upcoming sessions that will move (ET)</p>
                <ul className="mt-1 max-h-40 list-disc space-y-1 overflow-y-auto pl-5">
                  {change.sessions.map((session) => (
                    <li key={session.id}>
                      {formatSession(session.from)} → {formatSession(session.to)}
                      {new Date(session.to) < new Date() && (
                        <span className="text-destructive"> (this time has already passed)</span>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {movesWithoutEmail && (
              <p className="font-medium">
                The family won&apos;t be emailed about this change, so let them know.
              </p>
            )}

            <p className="text-muted-foreground">
              {context === "tutor"
                ? "Only moving one session? Go back and use Edit Session on your Dashboard instead."
                : "Only moving one session? Go back and edit that session in the schedule instead. The family isn't emailed about that, so let them know."}
            </p>
          </div>
        )}

        <AlertDialogFooter>
          <AlertDialogCancel>Go back</AlertDialogCancel>
          <AlertDialogAction onClick={onConfirm}>Change every session</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
