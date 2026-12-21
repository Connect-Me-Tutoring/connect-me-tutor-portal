import React from "react";
import { useState } from "react";
import { useTranslations } from "next-intl";
import { formatSessionDate, formatDateAdmin, formatSessionDuration } from "@/lib/utils";
import { Session, Meeting } from "@/types";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { HoverCard, HoverCardContent, HoverCardTrigger } from "@/components/ui/hover-card";
import {
  AlertDialog,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogCancel,
  AlertDialogAction,
} from "@/components/ui/alert-dialog";
import {
  Circle,
  Loader2,
  ChevronsLeft,
  ChevronsRight,
  ChevronLeft,
  ChevronRight,
  CalendarX,
  UserRoundPlus,
  CircleCheck,
  Undo2,
  Video,
} from "lucide-react";
import { SessionStatusBadge } from "@/components/sessions/SessionStatusBadge";
import { format, parseISO, isAfter, addDays } from "date-fns";
import { AlertDialogTrigger } from "@radix-ui/react-alert-dialog";
import { SessionExitFormTrigger } from "./SessionExitForm";
import CancellationForm from "./CancellationForm";
import EditSessionForm from "./EditSessionForm";
import { useDashboardContext } from "@/lib/contexts/dashboardContext";
import { MobileCard } from "@/components/ui/mobile-card";
import { useSessionTimeZone } from "@/lib/hooks/useSessionTimeZone";

const CurrentSessionsTable = ({
  meetings,
  totalPages,
  handleStatusChange,
  handlePageChange,
  handleRowsPerPageChange,
  handleUndoCancel,
}: any) => {
  const timeZone = useSessionTimeZone();
  const calculateDeadline = (sessionDate: Date) => {
    const deadlineDate = addDays(sessionDate, 2);
    const month: string = String(deadlineDate.getMonth() + 1).padStart(2, "0");
    const day: string = String(deadlineDate.getDate()).padStart(2, "0");

    const mmdd: string = `${month}/${day}`;
    return mmdd;
  };

  const sessionExitFormDeadline = (currSession: Session) => {
    const date = new Date(currSession.date);
    const deadlineDay = calculateDeadline(date);
    return (
      <>
        {isAfter(parseISO(currSession.date), Date.now())
          ? `SEF Due ${deadlineDay} 11:59 pm EST`
          : `SEF Due ${deadlineDay} 11:59 pm EST`}
      </>
    );
  };

  const TC = useDashboardContext();
  const t = useTranslations("tutorSessions.tables");
  const ui = useTranslations("common.uiLabels");
  return (
    <>
      <div className="hidden md:block w-full">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t("common.columns.status")}</TableHead>
              <TableHead>{t("common.columns.date")}</TableHead>
              <TableHead>{t("common.columns.title")}</TableHead>
              <TableHead>{t("common.columns.student")}</TableHead>
              <TableHead>{t("common.columns.duration")}</TableHead>
              <TableHead>{t("common.columns.meeting")}</TableHead>
              <TableHead>{t("common.columns.sessionExitForm")}</TableHead>
              <TableHead>{t("common.columns.actions")}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {TC.currentSessions.map((session) => (
              <TableRow key={session.id}>
                <TableCell>
                  <SessionStatusBadge status={session.status} />
                </TableCell>
                <TableCell>{formatSessionDate(session.date, timeZone)}</TableCell>
                <TableCell className="font-medium">
                  {t("common.sessionTitle", {
                    firstName: session.student?.firstName ?? "",
                    lastName: session.student?.lastName ?? "",
                  })}
                </TableCell>
                <TableCell>
                  {session.student?.firstName} {session.student?.lastName}
                </TableCell>
                <TableCell>{formatSessionDuration(session.duration)}</TableCell>
                <TableCell>
                  {session?.meeting?.meetingId ? (
                    <button
                      onClick={() => (window.location.href = `/meeting/${session?.meeting?.id}`)}
                      className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-connect-me-blue-2 transition-colors"
                    >
                      <Video className="h-4 w-4" />
                      {t("common.meetingLinkLabel")}
                    </button>
                  ) : (
                    <span className="text-sm text-muted-foreground/50">
                      {t("common.noMeetingLink")}
                    </span>
                  )}
                </TableCell>
                <TableCell>
                  <SessionExitFormTrigger currSession={session} />
                </TableCell>
                <TableCell className="flex content-center">
                  {/* Tutors can only edit Active sessions (editSession rejects the rest). */}
                  {session.status === "Active" && (
                    <EditSessionForm
                      session={session}
                      meetings={meetings}
                      handleStatusChange={handleStatusChange}
                      isDropdownItem={false}
                    />
                  )}

                  <HoverCard>
                    <HoverCardTrigger>
                      <Button
                        variant="ghost"
                        size="icon"
                        onClick={() =>
                          (window.location.href = "https://forms.gle/AC4an7K6NSNumDwKA")
                        }
                      >
                        <UserRoundPlus className="h-4 w-4" />
                      </Button>
                    </HoverCardTrigger>
                    <HoverCardContent>
                      <center>{t("current.requestSubstituteHover")}</center>
                    </HoverCardContent>
                  </HoverCard>
                  {/* Undo for cancelled sessions, cancel for active ones */}
                  {session.status === "Cancelled" || session.status === "Student Did Not Attend" ? (
                    <HoverCard>
                      <HoverCardTrigger asChild>
                        <Button
                          variant="ghost"
                          size="icon"
                          aria-label={ui("undoCancel")}
                          onClick={() => handleUndoCancel?.(session.id)}
                        >
                          <Undo2 className="h-4 w-4 text-connect-me-blue-3" />
                        </Button>
                      </HoverCardTrigger>
                      <HoverCardContent>
                        <center>{t("current.undoCancelHover")}</center>
                      </HoverCardContent>
                    </HoverCard>
                  ) : (
                    <AlertDialog>
                      <AlertDialogTrigger asChild>
                        <Button variant="ghost" size="icon">
                          <CalendarX className="h-4 w-4" color="#ef4444" />
                        </Button>
                      </AlertDialogTrigger>
                      <CancellationForm
                        session={session}
                        handleStatusChange={handleStatusChange}
                        onClose={() => {}}
                      />
                    </AlertDialog>
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>

      <div className="md:hidden space-y-4">
        {TC.currentSessions.map((session) => (
          <MobileCard key={session.id}>
            <div className="flex justify-between items-start gap-2">
              <div className="font-medium text-sm">
                {t("common.sessionTitle", {
                  firstName: session.student?.firstName ?? "",
                  lastName: session.student?.lastName ?? "",
                })}
              </div>
              <SessionStatusBadge status={session.status} className="whitespace-nowrap" />
            </div>
            <div className="text-sm text-muted-foreground">
              {formatSessionDate(session.date, timeZone)}
            </div>
            <div className="text-sm space-y-1">
              <div>
                {t("common.columns.duration")}: {formatSessionDuration(session.duration)}
              </div>
              <div>
                {session?.meeting?.meetingId ? (
                  <button
                    onClick={() => (window.location.href = `/meeting/${session?.meeting?.id}`)}
                    className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-connect-me-blue-2 transition-colors"
                  >
                    <Video className="h-4 w-4" />
                    {t("common.meetingLinkLabel")}
                  </button>
                ) : (
                  <span className="text-sm text-muted-foreground/50">
                    {t("common.noMeetingLinkMobile")}
                  </span>
                )}
              </div>
            </div>
            <div>
              <SessionExitFormTrigger currSession={session} />
            </div>
            <div className="flex flex-wrap items-center gap-1">
              {/* Tutors can only edit Active sessions (editSession rejects the rest). */}
              {session.status === "Active" && (
                <EditSessionForm
                  session={session}
                  meetings={meetings}
                  handleStatusChange={handleStatusChange}
                  isDropdownItem={false}
                />
              )}
              <Button
                variant="ghost"
                size="icon"
                onClick={() => (window.location.href = "https://forms.gle/AC4an7K6NSNumDwKA")}
              >
                <UserRoundPlus className="h-4 w-4" />
              </Button>
              {session.status === "Cancelled" || session.status === "Student Did Not Attend" ? (
                <Button
                  variant="ghost"
                  size="sm"
                  className="text-connect-me-blue-3 hover:text-connect-me-blue-4"
                  onClick={() => handleUndoCancel?.(session.id)}
                >
                  <Undo2 className="mr-1 h-4 w-4" />
                  {ui("undoCancel")}
                </Button>
              ) : (
                <AlertDialog>
                  <AlertDialogTrigger asChild>
                    <Button variant="ghost" size="icon">
                      <CalendarX className="h-4 w-4" color="#ef4444" />
                    </Button>
                  </AlertDialogTrigger>
                  <CancellationForm
                    session={session}
                    handleStatusChange={handleStatusChange}
                    onClose={() => {}}
                  />
                </AlertDialog>
              )}
            </div>
          </MobileCard>
        ))}
      </div>
    </>
  );
};

export default CurrentSessionsTable;
