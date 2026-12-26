"use client";
import React, { useState, useEffect, use } from "react";
import { Input } from "@/components/ui/input";
import ActiveSessionsTable from "../components/ActiveSessionsTable";
import CurrentSessionsTable from "../components/CurrentSessionsTable";
import CompletedSessionsTable from "../components/CompletedSessionsTable";
import SessionExitForm from "../components/SessionExitForm";
import { updateSession, editSession } from "@/lib/actions/session/server.actions";
import { undoCancelSession } from "@/lib/actions/tutor/actions";
import { rescheduleSession, cancelSession } from "@/lib/actions/session/server.actions";
import { getTutorEnrollmentsMissingSEF } from "@/lib/actions/enrollment/server.actions";
import { getErrorMessage } from "@/lib/utils/error";
import { Session, Profile, Meeting } from "@/types";
import toast from "react-hot-toast";
import { submitSessionExitFormFlow, type SessionExitFormOutcome } from "@/lib/session-exit-form";
import { useDashboardContext } from "@/lib/contexts/dashboardContext";
import { undoSessionExitForm } from "@/lib/actions/tutor/actions";
import { HOUR_REMOVED_UNDO_ERROR } from "@/constants/sessionExitForm";
import {
  getSessionTimePassed,
  sendStudentSEFFeedbackEmail,
} from "@/lib/actions/session/client.actions";
import {
  sendSessionRescheduleEmail,
  updateScheduledEmailBeforeSessions,
} from "@/lib/actions/email/server.actions";
import { StudentAnnouncementsRoomId } from "@/constants/chat";
import { format } from "date-fns";
import { isInEasternWeek } from "@/lib/utils/timezone";
import { useLoadMore } from "@/hooks/useLoadMore";

// Replace or insert a session, keeping the list in the order it was loaded in
const upsertSorted = (list: Session[], session: Session, dir: "asc" | "desc") =>
  [session, ...list.filter((s) => s.id !== session.id)].sort((a, b) => {
    const diff = new Date(a.date).getTime() - new Date(b.date).getTime();
    return dir === "asc" ? diff : -diff;
  });

// Same Eastern-time window the dashboard page uses to load the This Week table
const isThisWeek = (date: string) => isInEasternWeek(date);

const TutorDashboard = () => {
  const TC = useDashboardContext();

  useEffect(() => {
    if (!TC.profile?.id) return;

    getTutorEnrollmentsMissingSEF(TC.profile.id)
      .then((enrollments) => {
        if (enrollments.length === 0) return;

        const studentNames = enrollments
          .map((enrollment) =>
            enrollment.student
              ? `${enrollment.student.first_name} ${enrollment.student.last_name}`
              : null,
          )
          .filter((name): name is string => Boolean(name))
          .join(", ");

        toast.error(
          `You have missing Session Exit Forms for: ${studentNames}. Please submit them soon to avoid your enrollment being deactivated.`,
          { duration: 8000 },
        );
      })
      .catch((error) => {
        console.error("Failed to check for missing Session Exit Forms:", error);
      });
  }, [TC.profile?.id]);

  useEffect(() => {
    const search = TC.filterValueActiveSessions.toLowerCase();
    const filtered = TC.sessions.filter(
      (session) =>
        !search ||
        session.student?.firstName?.toLowerCase().includes(search) ||
        session.student?.lastName?.toLowerCase().includes(search),
    );
    TC.setFilteredSessions(filtered);
    TC.setCurrentPageActiveSessions(1);
  }, [TC.filterValueActiveSessions, TC.sessions]);

  useEffect(() => {
    const search = TC.filterValuePastSessions.toLowerCase();
    const filtered = TC.pastSessions.filter(
      (session) =>
        !search ||
        session.student?.firstName?.toLowerCase().includes(search) ||
        session.student?.lastName?.toLowerCase().includes(search),
    );
    TC.setFilteredPastSessions(filtered);
    TC.setCurrentPagePastSessions(1);
  }, [TC.filterValuePastSessions, TC.pastSessions]);

  const totalActiveSessionsPages = Math.ceil(
    TC.filteredSessions.length / TC.rowsPerPageActiveSessions,
  );
  const totalPastSessionsPages = Math.ceil(
    TC.filteredPastSessions.length / TC.rowsPerPagePastSessions,
  );

  const handleActiveSessionsPageChange = (newPage: number) => {
    TC.setCurrentPageActiveSessions(newPage);
  };

  const handleActiveSessionsRowsPerPageChange = (value: string) => {
    TC.setRowsPerPageActiveSessions(parseInt(value));
    TC.setCurrentPageActiveSessions(1);
  };

  const handlePastSessionsPageChange = (newPage: number) => {
    TC.setCurrentPagePastSessions(newPage);
  };

  const handlePastSessionsRowsPerPageChange = (value: string) => {
    TC.setRowsPerPagePastSessions(parseInt(value));
    TC.setCurrentPagePastSessions(1);
  };

  const handleReschedule = async (sessionId: string, newDate: string, meetingId: string) => {
    try {
      if (!TC.profile || !TC.profile.id) {
        console.error("No profile found cannot reschedule");
        return;
      }

      const updatedSession = await rescheduleSession(sessionId, newDate, meetingId);
      console.log("Updated session:", updatedSession);

      if (updatedSession) {
        TC.setCurrentSessions(
          TC.currentSessions.map((e: Session) => (e.id === updatedSession.id ? updatedSession : e)),
        );
        TC.setSessions(
          TC.sessions.map((e: Session) => (e.id === updatedSession.id ? updatedSession : e)),
        );

        const formattedDate = format(new Date(newDate), "MMMM d, yyyy");
        const formattedTime = format(new Date(newDate), "h:mm a");

        if (updatedSession.student?.email) {
          // The reschedule already persisted; an email failure must not report it as failed.
          try {
            await sendSessionRescheduleEmail(
              {
                studentName: `${updatedSession.student.firstName} ${updatedSession.student.lastName}`,
                tutorName: `${TC.profile.firstName} ${TC.profile.lastName}`,
                newDate: formattedDate,
                newTime: formattedTime,
                meetingLink: updatedSession.meeting?.link,
              },
              updatedSession.student.email,
            );
          } catch (error) {
            console.error("Failed to send reschedule email:", error);
          }
        }
      }
      TC.setSelectedSession(null);
      TC.setIsDialogOpen(false);
      toast.success("Session updated successfully");
    } catch (error) {
      console.error("Error requesting session reschedule:", error);
      toast.error("Failed to reschedule session");
    }
  };

  /**
   * Cancels, records a no-show, or edits (date and Zoom link) a session. Resolves to whether
   * it saved, so the calling dialog can stay open with the user's input on failure.
   */
  const handleStatusChange = async (updatedSession: Session): Promise<boolean> => {
    const isCancel = updatedSession.status === "Cancelled";
    const isNoShow = updatedSession.status === "Student Did Not Attend";
    const failureMessage = isCancel
      ? "Couldn't cancel the session. Please try again."
      : isNoShow
        ? "Couldn't mark the session as a no-show. Please try again."
        : "Couldn't update the session. Please try again.";

    try {
      let saved: Session;
      if (isCancel) {
        saved = await cancelSession(updatedSession, "tutor");
      } else if (isNoShow) {
        saved = await updateSession(updatedSession);
      } else {
        // Edits only send what a tutor may change; the server re-checks the room.
        const result = await editSession(
          updatedSession.id,
          updatedSession.date,
          updatedSession.meeting?.id ?? "",
        );
        if (!result.ok) {
          toast.error(result.error);
          return false;
        }
        saved = result.session;
      }

      if (saved.status === "Cancelled" || saved.status === "Student Did Not Attend") {
        TC.setCurrentSessions((prev) => prev.map((s) => (s.id === saved.id ? saved : s)));
        TC.setSessions((prev) => prev.filter((s) => s.id !== saved.id));
        TC.setPastSessions((prev) => upsertSorted(prev, saved, "desc"));
      } else {
        // An edit can move the session to another day, so re-sort it and keep This Week
        // limited to sessions that still fall in the current week.
        TC.setCurrentSessions((prev) =>
          isThisWeek(saved.date)
            ? upsertSorted(prev, saved, "asc")
            : prev.filter((s) => s.id !== saved.id),
        );
        TC.setSessions((prev) =>
          prev.some((s) => s.id === saved.id) ? upsertSorted(prev, saved, "asc") : prev,
        );
      }

      toast.success(
        isCancel ? "Session cancelled" : isNoShow ? "Session marked as no-show" : "Session updated",
      );
      return true;
    } catch (error) {
      console.error("Failed to update session:", error);
      toast.error(getErrorMessage(error, failureMessage));
      return false;
    }
  };

  /**
   * Returns the outcome instead of swallowing it, so the Session Exit Form knows whether to
   * close. Dashboard state is only updated from the session the server sends back.
   */
  const handleSessionComplete = async (
    session: Session,
    notes: string,
    isQuestionOrConcern: boolean,
    isFirstSession: boolean,
    subject: string,
    category?: string,
  ): Promise<SessionExitFormOutcome> => {
    const outcome = await submitSessionExitFormFlow({
      session,
      notes,
      isQuestionOrConcern,
      isFirstSession,
      subject,
      category,
    });
    if (!outcome.ok) return outcome;
    // Move the saved session out of the active list (it may have been Unconfirmed) and into
    // past sessions, keeping that list newest first.
    const saved = outcome.session;
    TC.setCurrentSessions((prev) => prev.map((s) => (s.id === saved.id ? saved : s)));
    TC.setSessions((prev) => prev.filter((s) => s.id !== saved.id));
    TC.setPastSessions((prev) =>
      [saved, ...prev.filter((s) => s.id !== saved.id)].sort(
        (a, b) => new Date(b.date).getTime() - new Date(a.date).getTime(),
      ),
    );
    TC.setIsSessionExitFormOpen(false);
    TC.setNotes("");
    TC.setNextClassConfirmed(false);

    if (outcome.alreadySubmitted) {
      toast("This Session Exit Form was already submitted.");
      return outcome;
    }

    toast.success("Session Marked Complete");
    // Only after a confirmed save, and only once. Failures toast on their own and don't
    // affect the saved form.
    sendStudentSEFFeedbackEmail(saved).catch(() => {});
    return outcome;
  };

  const handleUndoSessionExitForm = async (sessionId: string) => {
    console.log("Undo clicked:", sessionId);
    try {
      const timePassed = await getSessionTimePassed(sessionId);
      if (timePassed > 1000 * 60 * 60 * 24 * 7) {
        const err = new Error("Undo Expired");
        throw new Error("Undo Expired");
      }
      const result = await undoSessionExitForm(sessionId);
      if (!result.ok) {
        // The lists were loaded before the spot check: show the new status everywhere the
        // session appears, which hides its Undo buttons.
        const markRevoked = (prev: Session[]) =>
          prev.map((s) => (s.id === sessionId ? { ...s, status: "Hour Revoked" as const } : s));
        TC.setSessions(markRevoked);
        TC.setPastSessions(markRevoked);
        TC.setCurrentSessions(markRevoked);
        toast.error(HOUR_REMOVED_UNDO_ERROR);
        return;
      }
      const { session } = result;

      TC.setSessions((prev) => upsertSorted(prev, session, "asc"));
      TC.setPastSessions((prev) => prev.filter((s) => s.id !== sessionId));
      // Submit updates currentSessions in place, so the session is only here if it's this week
      TC.setCurrentSessions((prev) => prev.map((s) => (s.id === sessionId ? session : s)));

      toast.success("Session exit form undone");
    } catch (error) {
      const err = error as Error;
      console.error("Undo exit form failed:", err);
      if (err.message === "Undo Expired") {
        toast.error("Time To Undo Expired");
      } else {
        toast.error("Could not undo session exit form");
      }
    }
  };

  // why: restore cancelled session to active status and update UI state
  const handleUndoCancel = async (sessionId: string) => {
    // A no-show is recorded as a session exit form, so undo it like one.
    if (TC.currentSessions.find((s) => s.id === sessionId)?.status === "Student Did Not Attend") {
      return handleUndoSessionExitForm(sessionId);
    }
    const cancelledSession =
      TC.pastSessions.find((s) => s.id === sessionId) ??
      TC.currentSessions.find((s) => s.id === sessionId);
    if (!cancelledSession) return;
    // A session whose time has passed can't go back to Active: it would just be re-flagged
    // Unconfirmed overnight. Open the exit form so the tutor records what happened instead.
    if (new Date(cancelledSession.date) <= new Date()) {
      TC.setSelectedSession(cancelledSession);
      TC.setIsSessionExitFormOpen(true);
      return;
    }

    try {
      await undoCancelSession(sessionId, "Active");
      // The cancellation reason was stored as the exit form; the server clears it on undo.
      const restored: Session = { ...cancelledSession, status: "Active", session_exit_form: "" };
      TC.setCurrentSessions((prev) => prev.map((s) => (s.id === sessionId ? restored : s)));
      TC.setSessions((prev) => upsertSorted(prev, restored, "asc"));
      TC.setPastSessions((prev) => prev.filter((s) => s.id !== sessionId));
      toast.success("Session cancellation undone");
    } catch (error) {
      console.error("Failed to undo session cancellation", error);
      toast.error("Failed to undo session cancellation");
    }
  };

  const paginatedSessions = TC.filteredSessions.slice(
    (TC.currentPageActiveSessions - 1) * TC.rowsPerPageActiveSessions,
    TC.currentPageActiveSessions * TC.rowsPerPageActiveSessions,
  );

  const paginatedPastSessions = TC.filteredPastSessions.slice(
    (TC.currentPagePastSessions - 1) * TC.rowsPerPagePastSessions,
    TC.currentPagePastSessions * TC.rowsPerPagePastSessions,
  );

  const {
    visibleItems: visibleActiveSessions,
    hasMore: hasMoreActiveSessions,
    loadMore: loadMoreActiveSessions,
  } = useLoadMore(TC.filteredSessions);

  const {
    visibleItems: visiblePastSessions,
    hasMore: hasMorePastSessions,
    loadMore: loadMorePastSessions,
  } = useLoadMore(TC.filteredPastSessions);

  const handleInputChange = (e: { target: { name: string; value: string } }) => {
    const { name, value } = e.target;

    // Helper function to handle nested updates
    const handleNestedChange = (obj: any, key: string, value: any) => {
      const keys = key.split(".");
      let temp = obj;

      keys.forEach((k, index) => {
        if (index === keys.length - 1) {
          temp[k] = value;
        } else {
          temp[k] = temp[k] || {};
          temp = temp[k];
        }
      });

      return { ...obj };
    };

    if (TC.selectedSession) {
      TC.setSelectedSession((prevState) => handleNestedChange({ ...prevState }, name, value));
    }
  };

  return (
    <>
      {TC.selectedSession && (
        <SessionExitForm
          currSession={TC.selectedSession}
          handleSessionComplete={handleSessionComplete}
          handleStatusChange={handleStatusChange}
        />
      )}
      <div className="p-8">
        <h1 className="text-3xl font-bold mb-6">This Week</h1>
        <div className="flex space-x-6">
          <div className="flex-grow bg-white rounded-lg shadow p-6">
            <CurrentSessionsTable
              meetings={TC.meetings}
              totalPages={totalActiveSessionsPages}
              handleStatusChange={handleStatusChange}
              handleReschedule={handleReschedule}
              handleUndoCancel={handleUndoCancel}
              handlePageChange={handleActiveSessionsPageChange}
              handleRowsPerPageChange={handleActiveSessionsRowsPerPageChange}
              handleInputChange={handleInputChange}
            />
          </div>
        </div>
      </div>{" "}
      <div className="p-8">
        <h1 className="text-3xl font-bold mb-6">Active Sessions</h1>

        <div className="flex space-x-6">
          <div className="flex-grow bg-white rounded-lg shadow p-6">
            <div className="flex justify-between items-center mb-4">
              <div className="flex space-x-2">
                <Input
                  type="text"
                  placeholder="Filter sessions..."
                  className="w-64"
                  value={TC.filterValueActiveSessions}
                  onChange={(e) => TC.setFilterValueActiveSessions(e.target.value)}
                />
              </div>
            </div>

            <ActiveSessionsTable
              paginatedSessions={paginatedSessions}
              visibleSessions={visibleActiveSessions}
              hasMore={hasMoreActiveSessions}
              loadMore={loadMoreActiveSessions}
              meetings={TC.meetings}
              totalPages={totalActiveSessionsPages}
              handleStatusChange={handleStatusChange}
              handleReschedule={handleReschedule}
              handlePageChange={handleActiveSessionsPageChange}
              handleRowsPerPageChange={handleActiveSessionsRowsPerPageChange}
              handleInputChange={handleInputChange}
            />
          </div>
        </div>
      </div>
      <div className="p-8">
        <h1 className="text-3xl font-bold mb-6">Past Sessions</h1>

        <div className="flex space-x-6">
          <div className="flex-grow bg-white rounded-lg shadow p-6">
            <div className="flex justify-between items-center mb-4">
              <div className="flex space-x-2">
                <Input
                  type="text"
                  placeholder="Filter sessions..."
                  className="w-64"
                  value={TC.filterValuePastSessions}
                  onChange={(e) => TC.setFilterValuePastSessions(e.target.value)}
                />
              </div>
            </div>

            <CompletedSessionsTable
              paginatedSessions={paginatedPastSessions}
              visibleSessions={visiblePastSessions}
              hasMore={hasMorePastSessions}
              loadMore={loadMorePastSessions}
              totalPages={totalPastSessionsPages}
              handlePageChange={handlePastSessionsPageChange}
              handleRowsPerPageChange={handlePastSessionsRowsPerPageChange}
              handleUndoSessionExitForm={handleUndoSessionExitForm}
              handleUndoCancel={handleUndoCancel}
            />
          </div>
        </div>
      </div>
    </>
  );
};

export default TutorDashboard;
