import React from "react";
import { useState } from "react";
import { useTranslations } from "next-intl";
import { formatSessionDate, formatSessionDuration } from "@/lib/utils";
import { Session, Meeting } from "@/types";
import type { SessionExitFormOutcome } from "@/lib/session-exit-form";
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
import { AlertDialog, AlertDialogTrigger } from "@/components/ui/alert-dialog";
import {
  Circle,
  Loader2,
  ChevronsLeft,
  ChevronsRight,
  ChevronLeft,
  ChevronRight,
  CalendarX,
  UserRoundPlus,
  Copy,
  Ellipsis,
  Video,
} from "lucide-react";
import { SessionStatusBadge } from "@/components/sessions/SessionStatusBadge";
import { format, parseISO, isAfter } from "date-fns";
import { SessionExitFormTrigger } from "./SessionExitForm";
import CancellationForm from "./CancellationForm";
import EditSessionForm from "./EditSessionForm";
import { boolean } from "zod";
import { useDashboardContext } from "@/lib/contexts/dashboardContext";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { MobileCard } from "@/components/ui/mobile-card";
import { LoadMoreButton } from "@/components/ui/load-more-button";
import { useSessionTimeZone } from "@/lib/hooks/useSessionTimeZone";

interface SessionsTableProps {
  paginatedSessions: Session[];
  filteredSessions: Session[];
  meetings: Meeting[];
  currentPage: number;
  totalPages: number;
  rowsPerPage: string;
  selectedSession: Session | null;
  selectedSessionDate: string | null;
  isDialogOpen: boolean;
  isSessionExitFormOpen: boolean;
  notes: string;
  nextClassConfirmed: boolean;
  setSelectedSession: (session: Session | null) => void;
  setSelectedSessionDate: (date: string | null) => void;
  setIsDialogOpen: (open: boolean) => void;
  setIsSessionExitFormOpen: (open: boolean) => void;
  setNotes: (notes: string) => void;
  setNextClassConfirmed: (confirmed: boolean) => void;
  handleStatusChange: (session: Session) => void;
  handleReschedule: (sessionId: string, newDate: string, meetingId: string) => void;
  handleSessionComplete: (
    session: Session,
    notes: string,
    isQuestionOrConcern: boolean,
    isFirstSession: boolean,
    subject: string,
    category?: string,
  ) => Promise<SessionExitFormOutcome>;
  handlePageChange: (page: number) => void;
  handleRowsPerPageChange: (value: string) => void;
  handleInputChange: (e: { target: { name: string; value: string } }) => void;
}

const ActiveSessionsTable = ({
  paginatedSessions,
  visibleSessions,
  hasMore,
  loadMore,
  meetings,
  totalPages,
  handleStatusChange,
  handlePageChange,
  handleRowsPerPageChange,
}: any) => {
  const timeZone = useSessionTimeZone();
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
            {paginatedSessions.map((session: Session) => (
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
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button variant="ghost" size="icon" aria-label={ui("sessionActions")}>
                        <Ellipsis />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent>
                      <DropdownMenuGroup>
                        <DropdownMenuLabel>{t("common.columns.actions")}</DropdownMenuLabel>
                        <EditSessionForm
                          session={session}
                          meetings={meetings}
                          handleStatusChange={handleStatusChange}
                          isDropdownItem
                        />
                        <DropdownMenuItem
                          onClick={() =>
                            (window.location.href = "https://forms.gle/AC4an7K6NSNumDwKA")
                          }
                        >
                          <UserRoundPlus className="h-4 w-4 mr-2" />
                          {t("common.requestSubstitute")}
                        </DropdownMenuItem>
                        <AlertDialog>
                          <AlertDialogTrigger asChild>
                            <DropdownMenuItem
                              onSelect={(e) => {
                                e.preventDefault();
                              }}
                            >
                              <CalendarX className="h-4 w-4 mr-2" />
                              {t("active.cancelDialog.trigger")}
                            </DropdownMenuItem>
                          </AlertDialogTrigger>
                          <CancellationForm
                            session={session}
                            handleStatusChange={handleStatusChange}
                            onClose={() => {}}
                          />
                        </AlertDialog>
                      </DropdownMenuGroup>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>

        <div className="mt-4 hidden md:flex justify-between items-center">
          <span>{t("common.pagination.rowsTotal", { count: TC.filteredSessions.length })}</span>
          <div className="flex items-center space-x-2">
            <span>{t("common.pagination.rowsPerPage")}</span>
            <Select
              value={TC.rowsPerPageActiveSessions.toString()}
              onValueChange={handleRowsPerPageChange}
            >
              <SelectTrigger className="w-[70px]">
                <SelectValue placeholder={TC.rowsPerPageActiveSessions.toString()} />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="5">5</SelectItem>
                <SelectItem value="10">10</SelectItem>
                <SelectItem value="20">20</SelectItem>
              </SelectContent>
            </Select>
            <span>
              {t("common.pagination.page", {
                current: TC.currentPageActiveSessions,
                total: totalPages,
              })}
            </span>
            <div className="flex space-x-1">
              <Button
                variant="ghost"
                size="icon"
                onClick={() => handlePageChange(1)}
                disabled={TC.currentPageActiveSessions === 1}
              >
                <ChevronsLeft className="h-4 w-4" />
              </Button>
              <Button
                variant="ghost"
                size="icon"
                onClick={() => handlePageChange(TC.currentPageActiveSessions - 1)}
                disabled={TC.currentPageActiveSessions === 1}
              >
                <ChevronLeft className="h-4 w-4" />
              </Button>
              <Button
                variant="ghost"
                size="icon"
                onClick={() => handlePageChange(TC.currentPageActiveSessions + 1)}
                disabled={TC.currentPageActiveSessions === totalPages}
              >
                <ChevronRight className="h-4 w-4" />
              </Button>
              <Button
                variant="ghost"
                size="icon"
                onClick={() => handlePageChange(totalPages)}
                disabled={TC.currentPageActiveSessions === totalPages}
              >
                <ChevronsRight className="h-4 w-4" />
              </Button>
            </div>
          </div>
        </div>
      </div>

      <div className="md:hidden space-y-4">
        {(visibleSessions ?? []).map((session: Session) => (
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
            <div>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="ghost" size="icon" aria-label={ui("sessionActions")}>
                    <Ellipsis />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent>
                  <DropdownMenuGroup>
                    <DropdownMenuLabel>{t("common.columns.actions")}</DropdownMenuLabel>
                    <EditSessionForm
                      session={session}
                      meetings={meetings}
                      handleStatusChange={handleStatusChange}
                      isDropdownItem
                    />
                    <DropdownMenuItem
                      onClick={() => (window.location.href = "https://forms.gle/AC4an7K6NSNumDwKA")}
                    >
                      <UserRoundPlus className="h-4 w-4 mr-2" />
                      {t("common.requestSubstitute")}
                    </DropdownMenuItem>
                    <AlertDialog>
                      <AlertDialogTrigger asChild>
                        <DropdownMenuItem
                          onSelect={(e) => {
                            e.preventDefault();
                          }}
                        >
                          <CalendarX className="h-4 w-4 mr-2" />
                          {t("active.cancelDialog.trigger")}
                        </DropdownMenuItem>
                      </AlertDialogTrigger>
                      <CancellationForm
                        session={session}
                        handleStatusChange={handleStatusChange}
                        onClose={() => {}}
                      />
                    </AlertDialog>
                  </DropdownMenuGroup>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          </MobileCard>
        ))}
        <LoadMoreButton hasMore={!!hasMore} onClick={() => loadMore?.()} />
      </div>
    </>
  );
};

export default ActiveSessionsTable;
