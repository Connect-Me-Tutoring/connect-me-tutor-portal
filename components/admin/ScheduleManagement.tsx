"use client";
import React, { useState, useEffect, useMemo, useRef } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import {
  format,
  startOfWeek,
  endOfWeek,
  startOfMonth,
  endOfMonth,
  eachDayOfInterval,
  addWeeks,
  subWeeks,
  addDays,
  subDays,
  addMonths,
  subMonths,
  parseISO,
  isAfter,
  isSameDay,
  isSameMonth,
  isToday,
  isValid,
  previousDay,
  getDay,
} from "date-fns";
import { toZonedTime } from "date-fns-tz";
import { cn, getEasternWeekBounds } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import ProfileSelector from "@/components/ui/profile-selector";
import {
  Command,
  CommandDialog,
  CommandInput,
  CommandList,
  CommandEmpty,
  CommandItem,
  CommandGroup,
} from "../ui/command";
import {
  Dialog,
  DialogTrigger,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { ScrollArea } from "@/components/ui/scrollarea";
import { Popover, PopoverContent, PopoverTrigger } from "../ui/popover";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Circle, Loader2, ChevronDown, Check } from "lucide-react";
import {
  getMeetings,
  getAllProfiles,
  getMeeting,

  // checkMeetingsAvailability,
  // isMeetingAvailable,
} from "@/lib/actions/admin.actions";
import {
  addStandaloneSession,
  getCompletedSessionsCount,
  removeSessionServer,
  updateSession,
} from "@/lib/actions/session/server.actions";
import { addHours, areIntervalsOverlapping } from "date-fns";

import { getAllSessions } from "@/lib/actions/session/client.actions";
import { addSessions } from "@/lib/actions/session/client.actions";
import { getProfileWithProfileId } from "@/lib/actions/user/client.actions";
import { toast, Toaster } from "react-hot-toast";
import { getErrorMessage } from "@/lib/utils/error";
import { Session, Enrollment, Meeting, Profile } from "@/types";
import { getSessionTimespan } from "@/lib/utils";
import {
  ChevronRight,
  ChevronLeft,
  Calendar,
  GraduationCap,
  CircleUserRound,
  Users,
} from "lucide-react";
import { Textarea } from "../ui/textarea";
import { boolean } from "zod";
import { checkAvailableMeeting } from "@/lib/actions/meeting/client.actions";
import { getAllActiveEnrollments } from "@/lib/actions/enrollment/client.actions";
import { useMutation, useQueries, useQuery } from "@tanstack/react-query";
import { useQueryClient } from "@tanstack/react-query";
import { EASTERN_TIMEZONE } from "@/lib/utils/timezone";

const Schedule = () => {
  const t = useTranslations("adminSchedule");
  const ui = useTranslations("common.uiLabels");
  const queryClient = useQueryClient();
  const [currentWeek, setCurrentWeek] = useState(new Date());
  const [calendarView, setCalendarView] = useState<"day" | "week" | "month">("week");
  const [selectedDay, setSelectedDay] = useState(new Date());

  // keep currentWeek in sync when day view crosses week boundary
  useEffect(() => {
    if (calendarView === "day") setCurrentWeek(selectedDay);
  }, [selectedDay, calendarView]);

  // Pinned to America/New_York regardless of the admin's own browser timezone.
  const { weekStart: weekStartDate, weekEnd: weekEndDate } = getEasternWeekBounds(currentWeek);
  const weekEnd = weekEndDate.toISOString();
  const weekStart = weekStartDate.toISOString();
  // adapts fetch range to whichever view is active
  const queryStart =
    calendarView === "month" ? startOfWeek(startOfMonth(currentWeek)).toISOString() : weekStart;
  const queryEnd =
    calendarView === "month" ? endOfWeek(endOfMonth(currentWeek)).toISOString() : weekEnd;
  // const [enrollments, setEnrollments] = useState<Enrollment[]>([]);
  // const [meetings, setMeetings] = useState<Meeting[]>([]);
  // const [students, setStudents] = useState<Profile[]>([]);
  // const [tutors, setTutors] = useState<Profile[]>([]);
  const [loading, setLoading] = useState(false);
  const [selectedSession, setSelectedSession] = useState<Session | null>(null);
  const [isModalOpen, setIsModalOpen] = useState(false);

  const [isCheckingMeetingAvailability, setIsCheckingMeetingAvailability] = useState(false);
  const [meetingAvailabilityMap, setMeetingAvailabilityMap] = useState<Record<string, boolean>>({});
  const [allSessions, setAllSessions] = useState<Session[]>([]);

  const initialMount = useRef(true);
  const [isAddSessionOpen, setIsAddSessionOpen] = useState(false);
  const [openStudentOptions, setOpenStudentOptions] = useState(false);
  const [openTutorOptions, setOpentTutorOptions] = useState(false);
  const [selectedStudentId, setSelectedStudentId] = useState("");
  const [selectedTutorId, setSelectedTutorId] = useState("");
  const [studentSearch, setStudentSearch] = useState("");
  const [tutorSearch, setTutorSearch] = useState("");
  const [newSession, setNewSession] = useState<Partial<Session>>({
    student: {
      id: "",
      createdAt: "",
      role: "Student",
      userId: "",
      firstName: "",
      lastName: "",
      startDate: "",
      availability: [],
      email: "",
      phoneNumber: "",
      timeZone: "",
      subjects_of_interest: [],
      status: "Active",
      tutorIds: [],
      studentNumber: null,
      settingsId: "",
      languages_spoken: [],
    },
    tutor: {
      id: "",
      createdAt: "",
      role: "Student",
      userId: "",
      firstName: "",
      lastName: "",
      startDate: "",
      availability: [],
      email: "",
      phoneNumber: "",
      timeZone: "",
      subjects_of_interest: [],
      status: "Active",
      tutorIds: [],
      studentNumber: null,
      settingsId: "",
      languages_spoken: [],
    },
    date: new Date().toISOString(),
    summary: "",
    isFirstSession: false,
  });

  const formatDurationLabel = (hours: number): string => {
    const totalMinutes = Math.round(hours * 60);
    const h = Math.floor(totalMinutes / 60);
    const m = totalMinutes % 60;
    if (h === 0) return `${m} min`;
    if (m === 0) return `${h} ${h === 1 ? "hour" : "hours"}`;
    return `${h} ${h === 1 ? "hour" : "hours"} ${m} min`;
  };

  // Add Session dialog: day/start/end time inputs, from which date + duration
  // are derived (mirrors the day/startTime/endTime pattern in AvailabilityForm).
  const [newSessionDay, setNewSessionDay] = useState(format(new Date(), "yyyy-MM-dd"));
  const [newSessionStartTime, setNewSessionStartTime] = useState("");
  const [newSessionEndTime, setNewSessionEndTime] = useState("");

  const updateSessionDateAndDuration = async (day: string, startTime: string, endTime: string) => {
    if (!day || !startTime || !endTime) return;
    const start = new Date(`${day}T${startTime}`);
    const end = new Date(`${day}T${endTime}`);
    if (!isValid(start) || !isValid(end)) return;
    if (end <= start) {
      toast.error("End time must be after start time");
      return;
    }

    const durationMinutes = Math.round((end.getTime() - start.getTime()) / (1000 * 60));
    const duration = Math.round((durationMinutes / 60) * 100) / 100;
    const updatedSession: Partial<Session> = {
      ...newSession,
      date: start.toISOString(),
      duration,
    };
    await checkMeetingAvailabilites(updatedSession as Session);
    setNewSession(updatedSession);
  };

  // useEffect(() => {
  //   const fetchData = () => {
  //     // setCurrentWeek(initialCurrentWeek)
  //     setWeekStart(initialCurrWeekStart)
  //     setWeekEnd(initialCurrWeekEnd)
  //     setSessions(initialSessions)
  //     setEnrollments(initialEnrollments)
  //     setMeetings(initialMeetings)
  //     setStudents(initialStudents)
  //     setTutors(initialTutors)
  //   };
  //   fetchData();
  //   setLoading(false)
  // }, []);

  // const currWeekStart = startOfWeek(currentWeek).toISOString();
  // const currWeekEnd = endOfWeek(currentWeek).toISOString();

  const query = useQueries({
    queries: [
      {
        queryKey: ["sessions", queryStart, queryEnd],
        queryFn: async () => {
          // weekly chunks to avoid supabase 1000 row cap
          const fetches: Promise<Session[]>[] = [];
          let cursor = startOfWeek(new Date(queryStart));
          const end = new Date(queryEnd);
          while (cursor <= end) {
            fetches.push(
              getAllSessions(cursor.toISOString(), endOfWeek(cursor).toISOString(), "date", true),
            );
            cursor = addWeeks(cursor, 1);
          }
          return (await Promise.all(fetches)).flat();
        },
      },
      {
        queryKey: ["students"],
        queryFn: () => getAllProfiles("Student"),
      },
      {
        queryKey: ["tutors"],
        queryFn: () => getAllProfiles("Tutor"),
      },
      {
        queryKey: ["meetings"],
        queryFn: () => getMeetings(),
      },
      {
        // counted in the database rather than derived from `sessions` so the number stays
        // right even if the session fetch above is ever capped. Keyed under "sessions" so
        // the existing broad invalidations refresh it too.
        queryKey: ["sessions", "completed", queryStart, queryEnd],
        queryFn: () => getCompletedSessionsCount(queryStart, queryEnd),
      },
    ],
  });

  const [sessionsResult, studentsResult, tutorsResult, meetingsResult, completedSessionsResult] =
    query;

  const sessions = sessionsResult.data || [];
  const students = studentsResult.data || [];
  const tutors = tutorsResult.data || [];
  const meetings = meetingsResult.data || [];
  const completedSessions = completedSessionsResult.data ?? 0;

  let isLoading = sessionsResult.isLoading;

  // const [sessions, setSessions] = useState<Session[]>([]);

  // useEffect(() => {
  //   const fetchData = async () => {
  //     setLoading(true)
  //     try {
  //       // const [
  //       //   fetchedSessions,
  //       //   fetchedEnrollments,
  //       //   fetchedMeetings,
  //       //   fetchedStudents,
  //       //   fetchedTutors,
  //       // ] = await Promise.all([
  //       //   fetchSessions(currWeekStart, currWeekEnd),
  //       //   fetchEnrollments(currWeekEnd),
  //       //   fetchMeetings(),
  //       //   fetchStudents(),
  //       //   fetchTutors(),
  //       // ]);

  //       fetchSessions(weekStart, weekEnd).then(
  //         (fetchedSessions) => fetchedSessions && setSessions(fetchedSessions)
  //       );
  //       // fetchEnrollments(currWeekEnd).then(
  //       //   (fetchedEnrollments) =>
  //       //     fetchedEnrollments && setEnrollments(fetchedEnrollments)
  //       // );
  //       // fetchMeetings().then(
  //       //   (fetchedMeetings) => fetchedMeetings && setMeetings(fetchedMeetings)
  //       // );
  //       // fetchStudents().then(
  //       //   (fetchedStudents) => fetchedStudents && setStudents(fetchedStudents)
  //       // );
  //       // fetchTutors().then(
  //       //   (fetchedTutors) => fetchedTutors && setTutors(fetchedTutors)
  //       // );

  //       // if (fetchedSessions) setSessions(fetchedSessions);
  //       // if (fetchedEnrollments) setEnrollments(fetchedEnrollments);
  //       // if (fetchedMeetings) setMeetings(fetchedMeetings);
  //       // if (fetchedStudents) setStudents(fetchedStudents);
  //       // if (fetchedTutors) setTutors(fetchedTutors);
  //     } catch (error) {
  //       console.error("Failed to fetch data:", error);
  //     } finally {
  //       setLoading(false)
  //     }

  //     // setWeekStart(currWeekStart);
  //     // setWeekEnd(currWeekEnd);
  //   };
  //   // fetchData();

  //   // setSessions()
  //   toast.success("Switched Week")
  // }, [currentWeek]);

  const fetchSessions = async (weekStart: string, weekEnd: string) => {
    try {
      // const fetchedSessions = await queryClient.fetchQuery({
      //   queryKey: [weekStart, weekEnd],
      //   queryFn: async () => {
      return getAllSessions(weekStart, weekEnd, "date", true);
      //   },
      // });
      // return fetchedSessions;
      // setSessions(fetchedSessions);
    } catch (error) {
      console.error("Failed to fetch sessions:", error);
      toast.error(t("scheduleManagement.toasts.sessionsLoadError"));
    }
  };

  const fetchStudents = async () => {
    try {
      return await queryClient.fetchQuery({
        queryKey: ["Student"],
        queryFn: async () => getAllProfiles("Student"),
      });
      // if (fetchedStudents) {
      //   setStudents(fetchedStudents);
      // }
      // return fetchedStudents;
    } catch (error) {
      console.error("Failed to fetch students:", error);
      toast.error(t("scheduleManagement.toasts.studentsLoadError"));
    }
  };

  const fetchEnrollments = async (endOfWeek: string) => {
    try {
      // const fetchedEnrollments = await getAllEnrollments();
      return await queryClient.fetchQuery({
        queryKey: [endOfWeek],
        queryFn: async () => getAllActiveEnrollments(endOfWeek),
      });
      // setEnrollments(fetchedEnrollments);
      // return fetchedEnrollments;
    } catch (error) {
      console.error("Failed to fetch enrollments:", error);
      toast.error(t("scheduleManagement.toasts.enrollmentsLoadError"));
    }
  };

  const fetchMeetings = async () => {
    try {
      return await queryClient.fetchQuery({
        queryKey: [],
        queryFn: async () => getMeetings(),
      });
      // if (fetchedMeetings) {
      //   setMeetings(fetchedMeetings);
      // }
      // return fetchedMeetings
    } catch (error) {
      console.error("Failed to fetch meetings:", error);
      toast.error(t("scheduleManagement.toasts.meetingsLoadError"));
    }
  };

  const fetchTutors = async () => {
    try {
      return await queryClient.fetchQuery({
        queryKey: ["Tutor"],
        queryFn: async () => getAllProfiles("Tutor"),
      });
      // if (fetchedTutors) {
      //   setTutors(fetchedTutors);
      // }
    } catch (error) {
      console.error("Failed to fetch students:", error);
      toast.error(t("scheduleManagement.toasts.studentsLoadError"));
    }
  };

  const fetchAllSessionsFromSchedule = async () => {
    try {
      const data = await getAllSessions();
      if (!data) throw new Error("Unable to retrieve all sessions");
      setAllSessions(data);
    } catch (error) {
      console.error("Failed to fetch all sessions", error);
      throw error;
    }
  };

  const checkMeetingAvailabilites = async (session: Session) => {
    try {
      setIsCheckingMeetingAvailability(true);
      const updatedMeetingAvailability = await checkAvailableMeeting(session, meetings);
      setMeetingAvailabilityMap(updatedMeetingAvailability);
    } catch (error) {
      toast.error(t("scheduleManagement.toasts.meetingAvailabilityError"));
      console.error("Unable to find available meeting links", error);
    } finally {
      setIsCheckingMeetingAvailability(false);
    }
  };

  const updateWeekMutation = useMutation({
    mutationFn: ({ enrollments }: { enrollments: Enrollment[] }) =>
      addSessions(weekStart, weekEnd, enrollments, sessions),
    onMutate: async () => {},
    onSuccess: (newSessions: Session[]) => {
      queryClient.invalidateQueries({ queryKey: ["sessions"] }); // broad invalidation catches any date range
      toast.success(t("scheduleManagement.toasts.sessionsAdded", { count: newSessions.length }));
    },
    onError: (error: any, _, context) => {
      error?.digest === "4161161223"
        ? toast.error(t("scheduleManagement.toasts.waitAddingSessions"))
        : toast.error(
            getErrorMessage(error, t("scheduleManagement.toasts.addSessionsFailedFallback")),
          );
    },
    onSettled: () => {},
  });
  // refetch enrollments first so deleted ones dont spawn sessions
  const handleUpdateWeek = async () => {
    const freshEnrollments =
      (await queryClient.fetchQuery({
        queryKey: ["enrollments", weekEnd],
        queryFn: () => getAllActiveEnrollments(weekEnd),
      })) ?? [];

    updateWeekMutation.mutate({ enrollments: freshEnrollments });
  };

  // groups sessions by day key so cells just do a map lookup
  const sessionsByDay = useMemo(() => {
    const map = new Map<string, Session[]>();
    for (const session of sessions) {
      if (!session?.date) continue;
      try {
        const dayKey = format(
          toZonedTime(parseISO(session.date), "America/New_York"),
          "yyyy-MM-dd",
        );
        if (!map.has(dayKey)) map.set(dayKey, []);
        map.get(dayKey)!.push(session);
      } catch {}
    }
    return map;
  }, [sessions]);

  const getValidSessionsForDay = (day: Date) => sessionsByDay.get(format(day, "yyyy-MM-dd")) || [];

  const removeSessionMutation = useMutation({
    mutationFn: (sessionId: string) => removeSessionServer(sessionId),
    onMutate: async (sessionId: string) => {
      await queryClient.cancelQueries({ queryKey: ["sessions"] });
      const prevSessions = queryClient.getQueryData<Session[]>(["sessions", queryStart, queryEnd]);

      queryClient.setQueryData(
        ["sessions", queryStart, queryEnd],
        (sessions: Session[] | undefined) =>
          sessions ? sessions.filter((session) => session.id !== sessionId) : [],
      );

      return { prevSessions };
    },
    onSuccess: () => {
      setIsModalOpen(false);
      toast.success(t("scheduleManagement.toasts.sessionRemoved"));
    },
    onError: (error: any, sessionId, context) => {
      if (context) {
        queryClient.setQueryData(["sessions", queryStart, queryEnd], context.prevSessions);
      }
      console.error("Failed to remove session", error);
      toast.error(t("scheduleManagement.toasts.sessionRemoveFailed"));
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ["sessions"] });
    },
  });

  const handleRemoveSession = async (sessionId: string) => {
    removeSessionMutation.mutate(sessionId);
  };

  const handleUpdateSession = async (updatedSession: Session) => {
    try {
      await updateSession(updatedSession);
      toast.success(t("scheduleManagement.toasts.sessionUpdated"));
      setIsModalOpen(false);
      // the old call refetched into a discarded promise, so changing a status here never
      // repainted the grid or the counts. Invalidate instead, like the remove flow does.
      queryClient.invalidateQueries({ queryKey: ["sessions"] });
    } catch (error) {
      console.error("Failed to update session:", error);
      toast.error(t("scheduleManagement.toasts.sessionUpdateFailed"));
    }
  };

  const handleAddSession = async () => {
    const missingFields: string[] = [];
    if (!newSession.student?.id) missingFields.push("Student");
    if (!newSession.tutor?.id) missingFields.push("Tutor");
    if (!newSession.date || !newSession.duration) missingFields.push("Day/Start/End Time");
    if (!newSession.meeting?.id) missingFields.push("Meeting Link");

    if (missingFields.length > 0) {
      toast.error(
        `Missing required field${missingFields.length > 1 ? "s" : ""}: ${missingFields.join(", ")}`,
      );
      return;
    }

    try {
      await addStandaloneSession(newSession as Session);
      fetchSessions(weekStart, weekEnd);
      toast.success(t("scheduleManagement.toasts.sessionAdded"));
      setIsAddSessionOpen(false);
      // Don't carry "First Session" over to the next session added from this dialog.
      setNewSession((prev) => ({ ...prev, isFirstSession: false }));
    } catch (error) {
      toast.error(t("scheduleManagement.toasts.sessionAddError"));
    }
  };

  const handleInputChange = (e: { target: { name: string; value: string } }) => {
    const { name, value } = e.target;

    setNewSession((prev) => {
      if (!prev) return {} as Session;

      const updated = { ...prev };

      if (name.includes(".")) {
        const [parent, child] = name.split(".");
        if (parent === "student" || parent === "tutor") {
          const parentObj = (updated[parent] || {}) as Profile;
          updated[parent] = {
            ...parentObj,
            [child]: value,
          };
        }
      } else {
        if (name in updated) {
          (updated as any)[name] = value;
        }
      }

      return updated;
    });
  };

  const weekDays = eachDayOfInterval({
    start: startOfWeek(currentWeek),
    end: endOfWeek(currentWeek),
  });

  const goToPrevious = () => {
    if (calendarView === "day") setSelectedDay((d) => subDays(d, 1));
    else if (calendarView === "week") setCurrentWeek((w) => subWeeks(w, 1));
    else setCurrentWeek((w) => subMonths(w, 1));
  };
  const goToNext = () => {
    if (calendarView === "day") setSelectedDay((d) => addDays(d, 1));
    else if (calendarView === "week") setCurrentWeek((w) => addWeeks(w, 1));
    else setCurrentWeek((w) => addMonths(w, 1));
  };
  // jumps to a specific date, view aware
  const goToDate = (date: Date) => {
    setCurrentWeek(date);
    setSelectedDay(date);
  };

  const HOURS = Array.from({ length: 16 }, (_, i) => i + 7);

  const getSessionHour = (dateStr: string) => {
    const d = toZonedTime(parseISO(dateStr), "America/New_York");
    return d.getHours();
  };
  const getSessionMinutes = (dateStr: string) => {
    const d = toZonedTime(parseISO(dateStr), "America/New_York");
    return d.getMinutes();
  };

  const formatHourLabel = (hour: number) => {
    const amLabel = t("time.am");
    const pmLabel = t("time.pm");
    if (hour === 0) return `12:00 ${amLabel}`;
    if (hour < 12) return `${hour}:00 ${amLabel}`;
    if (hour === 12) return `12:00 ${pmLabel}`;
    return `${hour - 12}:00 ${pmLabel}`;
  };

  const monthStart = startOfMonth(currentWeek);
  const monthEnd = endOfMonth(currentWeek);
  const monthCalendarStart = startOfWeek(monthStart);
  const monthCalendarEnd = endOfWeek(monthEnd);
  const monthDays = eachDayOfInterval({
    start: monthCalendarStart,
    end: monthCalendarEnd,
  });

  const sessionStats = useMemo(
    () => ({
      totalSessions: sessions.length,
      completedSessions,
      tutorsInvolved: new Set(sessions.map((s) => s?.tutor?.id)).size,
      studentsThisWeek: new Set(sessions.map((s) => s?.student?.id)).size,
      totalStudents: students.length,
    }),
    [sessions, students, completedSessions],
  );

  const SessionCard = ({ session }: { session: Session }) => (
    <div
      onClick={() => {
        setSelectedSession(session);
        setIsModalOpen(true);
      }}
      className={cn(
        "rounded-md px-2 py-1 text-xs cursor-pointer border-l-2 truncate hover:shadow-md transition-shadow",
        session.status === "Complete"
          ? "bg-green-100 border-l-4 border-l-green-500 text-green-900"
          : session.status === "Cancelled"
            ? "bg-red-100 border-l-4 border-l-red-500 text-red-900 line-through opacity-80"
            : session.status === "Student Did Not Attend"
              ? "bg-orange-100 border-l-4 border-l-orange-500 text-orange-900"
              : session.status === "Unconfirmed"
                ? "bg-amber-100 border-l-4 border-l-amber-500 text-amber-900"
                : session.isStandalone == true
                  ? "bg-purple-100 border-l-4 border-l-purple-500 text-purple-900"
                  : "bg-blue-100 border-l-4 border-l-blue-500 text-blue-900",
      )}
    >
      <div className="flex items-center justify-between gap-1">
        <p className="font-medium truncate">
          {session.tutor?.firstName} {session.tutor?.lastName}
        </p>
        {session.isFirstSession && (
          <span
            title={t("scheduleManagement.sessionDetailsDialog.firstSessionBadge")}
            className="shrink-0 inline-flex items-center px-1.5 py-0.5 rounded text-[9px] font-semibold bg-indigo-100 text-indigo-700 border border-indigo-200"
          >
            {t("scheduleManagement.firstOrdinal")}
          </span>
        )}
      </div>
      <p className="truncate text-[11px] opacity-80">
        {session.student?.firstName} {session.student?.lastName}
      </p>
      <p className="text-[10px] opacity-60">{getSessionTimespan(session.date, session.duration)}</p>
    </div>
  );

  const getHeaderText = () => {
    if (calendarView === "day") return format(selectedDay, "EEEE, MMMM d, yyyy");
    if (calendarView === "month") return format(currentWeek, "MMMM yyyy");
    return `${format(weekDays[0], "MMM d")} - ${format(weekDays[6], "MMM d, yyyy")}`;
  };

  return (
    <>
      <Toaster />
      <div className="p-6 bg-gray-50 min-h-screen">
        <div className="bg-white rounded-xl shadow-sm p-4 mb-4">
          <div className="flex flex-col">
            <div className="flex min-w-0 flex-wrap items-center gap-2">
              <Popover>
                <PopoverTrigger asChild>
                  <Button variant="outline" size="sm">
                    {t("scheduleManagement.toolbar.today")}
                  </Button>
                </PopoverTrigger>
                <PopoverContent className="w-auto p-3" align="start">
                  <div className="flex flex-col gap-2">
                    <Button variant="ghost" size="sm" onClick={() => goToDate(new Date())}>
                      {t("scheduleManagement.toolbar.goToToday")}
                    </Button>
                    <Input
                      type="date"
                      onChange={(e) => {
                        const d = new Date(e.target.value + "T12:00:00");
                        if (isValid(d)) goToDate(d);
                      }}
                    />
                  </div>
                </PopoverContent>
              </Popover>
              <Button variant="ghost" size="icon" onClick={goToPrevious}>
                <ChevronLeft className="h-4 w-4" />
              </Button>
              <Button variant="ghost" size="icon" onClick={goToNext}>
                <ChevronRight className="h-4 w-4" />
              </Button>
              <h2 className="ml-2 min-w-0 text-base font-semibold text-gray-800 sm:text-lg">
                {getHeaderText()}
              </h2>
            </div>

            <div className="flex items-center justify-between flex-wrap gap-2">
              <div className="flex flex-wrap items-center gap-3 text-xs text-gray-500">
                {[
                  { color: "bg-green-500", labelKey: "complete" },
                  { color: "bg-red-500", labelKey: "cancelled" },
                  { color: "bg-orange-500", labelKey: "noShow" },
                  { color: "bg-amber-500", labelKey: "unconfirmed" },
                  { color: "bg-blue-500", labelKey: "active" },
                  { color: "bg-purple-500", labelKey: "standalone" },
                ].map(({ color, labelKey }) => (
                  <span key={labelKey} className="flex items-center gap-1">
                    <span className={`inline-block h-2 w-2 rounded-full ${color}`} />
                    {t(`scheduleManagement.legend.${labelKey}`)}
                  </span>
                ))}
                <span className="flex items-center gap-1.5 border-l pl-3">
                  <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-semibold bg-indigo-100 text-indigo-700 border border-indigo-200">
                    {t("scheduleManagement.firstOrdinal")}
                  </span>
                  {t("scheduleManagement.sessionDetailsDialog.firstSessionBadge")}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="flex bg-gray-100 rounded-lg p-0.5">
                  {(["day", "week", "month"] as const).map((view) => (
                    <button
                      key={view}
                      onClick={() => setCalendarView(view)}
                      className={cn(
                        "px-3 py-1.5 text-sm font-medium rounded-md transition-colors capitalize",
                        calendarView === view
                          ? "bg-white shadow-sm text-gray-900"
                          : "text-gray-500 hover:text-gray-700",
                      )}
                    >
                      {t(`scheduleManagement.views.${view}`)}
                    </button>
                  ))}
                </div>

                <Button
                  onClick={handleUpdateWeek}
                  disabled={isLoading}
                  size="sm"
                  className="bg-connect-me-blue-3 hover:bg-connect-me-blue-4"
                >
                  {isLoading ? (
                    <>
                      <Loader2 className="mr-1 h-3 w-3 animate-spin" />
                      {t("scheduleManagement.toolbar.loading")}
                    </>
                  ) : (
                    t("scheduleManagement.toolbar.updateWeek")
                  )}
                </Button>

                <Dialog open={isAddSessionOpen} onOpenChange={setIsAddSessionOpen}>
                  <DialogTrigger asChild>
                    <Button size="sm" className="bg-connect-me-blue-4 hover:bg-connect-me-blue-5">
                      {t("scheduleManagement.addSessionDialog.title")}
                    </Button>
                  </DialogTrigger>
                  <DialogContent>
                    <DialogHeader>
                      <DialogTitle>{t("scheduleManagement.addSessionDialog.title")}</DialogTitle>
                    </DialogHeader>
                    <ScrollArea className="pr-4">
                      <div className="grid gap-4 py-4">
                        <ProfileSelector
                          label={t("scheduleManagement.addSessionDialog.studentLabel")}
                          profiles={students}
                          selectedId={selectedStudentId}
                          onSelect={(id) => {
                            setSelectedStudentId(id);
                            handleInputChange({
                              target: { name: "student.id", value: id },
                            });
                          }}
                          placeholder={t("scheduleManagement.shared.selectAStudent")}
                        />
                        <ProfileSelector
                          label={t("scheduleManagement.addSessionDialog.tutorLabel")}
                          profiles={tutors}
                          selectedId={selectedTutorId}
                          onSelect={(id) => {
                            setSelectedTutorId(id);
                            handleInputChange({
                              target: { name: "tutor.id", value: id },
                            });
                          }}
                          placeholder={t("scheduleManagement.shared.selectATutor")}
                        />
                        <div className="grid gap-1.5">
                          <Label htmlFor="sessionDay">
                            {t("scheduleManagement.addSessionDialog.dayLabel")}
                          </Label>
                          <Input
                            id="sessionDay"
                            name="sessionDay"
                            type="date"
                            value={newSessionDay}
                            onChange={(e) => {
                              setNewSessionDay(e.target.value);
                              updateSessionDateAndDuration(
                                e.target.value,
                                newSessionStartTime,
                                newSessionEndTime,
                              );
                            }}
                            disabled={isCheckingMeetingAvailability}
                          />
                        </div>
                        <div className="grid gap-1.5">
                          <Label htmlFor="sessionStartTime">
                            {t("scheduleManagement.addSessionDialog.startTimeLabel")}
                          </Label>
                          <Input
                            id="sessionStartTime"
                            name="sessionStartTime"
                            type="time"
                            value={newSessionStartTime}
                            onChange={(e) => {
                              setNewSessionStartTime(e.target.value);
                              updateSessionDateAndDuration(
                                newSessionDay,
                                e.target.value,
                                newSessionEndTime,
                              );
                            }}
                            disabled={isCheckingMeetingAvailability}
                          />
                        </div>
                        <div className="grid gap-1.5">
                          <Label htmlFor="sessionEndTime">
                            {t("scheduleManagement.addSessionDialog.endTimeLabel")}
                          </Label>
                          <Input
                            id="sessionEndTime"
                            name="sessionEndTime"
                            type="time"
                            value={newSessionEndTime}
                            onChange={(e) => {
                              setNewSessionEndTime(e.target.value);
                              updateSessionDateAndDuration(
                                newSessionDay,
                                newSessionStartTime,
                                e.target.value,
                              );
                            }}
                            disabled={isCheckingMeetingAvailability}
                          />
                        </div>
                        {newSession.date && newSession.duration ? (
                          <p className="-mt-2 text-xs text-muted-foreground">
                            {getSessionTimespan(newSession.date, newSession.duration)} EST (
                            {formatDurationLabel(newSession.duration)})
                          </p>
                        ) : null}
                        <div className="grid gap-1.5">
                          <Label>{t("scheduleManagement.addSessionDialog.meetingLinkLabel")}</Label>
                          <div>
                            <Select
                              value={newSession?.meeting?.id || ""}
                              disabled={!newSession.duration || isCheckingMeetingAvailability}
                              onValueChange={async (value) => {
                                setNewSession({
                                  ...newSession,
                                  meeting: await getMeeting(value),
                                });
                              }}
                            >
                              <SelectTrigger>
                                <SelectValue>
                                  {!newSession.duration
                                    ? t("scheduleManagement.addSessionDialog.setTimesFirst")
                                    : newSession?.meeting?.name ||
                                      t("scheduleManagement.shared.selectAMeeting")}
                                </SelectValue>
                              </SelectTrigger>
                              <SelectContent>
                                {meetings.map((meeting) => (
                                  <SelectItem
                                    key={meeting.id}
                                    value={meeting.id}
                                    className="flex items-center justify-between"
                                  >
                                    <span>{meeting.name}</span>
                                    <Circle
                                      className={`w-2 h-2 ml-2 ${
                                        meetingAvailabilityMap[meeting.id]
                                          ? "text-green-500"
                                          : "text-red-500"
                                      } fill-current`}
                                    />
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                          </div>
                        </div>
                        <div className="flex items-center space-x-2 pt-1">
                          <input
                            type="checkbox"
                            id="newIsFirstSession"
                            checked={Boolean(newSession.isFirstSession)}
                            onChange={(e) =>
                              setNewSession({
                                ...newSession,
                                isFirstSession: e.target.checked,
                              })
                            }
                            className="h-4 w-4 rounded border-gray-300 text-indigo-600 focus:ring-indigo-500 cursor-pointer"
                          />
                          <Label
                            htmlFor="newIsFirstSession"
                            className="text-sm font-medium cursor-pointer"
                          >
                            {t("scheduleManagement.sessionDetailsDialog.firstSessionBadge")}
                          </Label>
                        </div>
                        <Button
                          onClick={handleAddSession}
                          disabled={
                            isCheckingMeetingAvailability ||
                            !newSession.duration ||
                            !newSession.meeting?.id
                          }
                          className="bg-connect-me-blue-3"
                        >
                          {isCheckingMeetingAvailability ? (
                            <>
                              {t("scheduleManagement.addSessionDialog.checkingAvailability")}
                              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                            </>
                          ) : (
                            t("scheduleManagement.addSessionDialog.title")
                          )}
                        </Button>
                      </div>
                    </ScrollArea>
                  </DialogContent>
                </Dialog>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-6 mt-3 pt-3 border-t text-sm text-gray-500">
            <span>
              <span className="font-medium text-gray-700">{sessionStats.totalSessions}</span>{" "}
              {t("scheduleManagement.stats.sessions")}
            </span>
            <span>
              <span className="font-medium text-gray-700">{sessionStats.completedSessions}</span>{" "}
              {t("scheduleManagement.stats.completed")}
            </span>
            <span>
              <span className="font-medium text-gray-700">{sessionStats.tutorsInvolved}</span>{" "}
              {t("scheduleManagement.stats.tutors")}
            </span>
            <span>
              <span className="font-medium text-gray-700">{sessionStats.studentsThisWeek}</span> /{" "}
              {sessionStats.totalStudents} {t("scheduleManagement.stats.students")}
            </span>
          </div>
        </div>

        {isLoading ? (
          <div className="bg-white rounded-xl shadow-sm p-10">
            <div className="text-center">
              <Calendar className="w-8 h-8 animate-spin mx-auto text-blue-500" />
              <p className="mt-3 text-gray-500 text-sm">
                {t("scheduleManagement.loadingSessions")}
              </p>
            </div>
          </div>
        ) : (
          <>
            {calendarView === "week" && (
              <div className="overflow-x-auto rounded-xl bg-white shadow-sm">
                <div className="min-w-[960px] overflow-hidden rounded-xl">
                  <div className="grid grid-cols-[56px_repeat(7,minmax(128px,1fr))] border-b">
                    <div className="border-r" />
                    {weekDays.map((day) => (
                      <div
                        key={day.toISOString()}
                        className={cn(
                          "min-w-0 border-r py-3 text-center last:border-r-0",
                          isToday(day) && "bg-blue-50",
                        )}
                      >
                        <p className="text-xs uppercase text-gray-500">{format(day, "EEE")}</p>
                        <p
                          className={cn(
                            "mx-auto flex h-8 w-8 items-center justify-center rounded-full text-lg font-semibold",
                            isToday(day) ? "bg-blue-600 text-white" : "text-gray-800",
                          )}
                        >
                          {format(day, "d")}
                        </p>
                      </div>
                    ))}
                  </div>

                  <div className="grid grid-cols-[56px_repeat(7,minmax(128px,1fr))]">
                    {HOURS.map((hour) => (
                      <React.Fragment key={hour}>
                        <div className="flex min-h-[36px] items-start justify-end border-r border-b pr-2 pt-1">
                          <span className="text-[11px] text-gray-400">{formatHourLabel(hour)}</span>
                        </div>
                        {weekDays.map((day) => {
                          const daySessions = getValidSessionsForDay(day).filter(
                            (s) => getSessionHour(s.date) === hour,
                          );
                          return (
                            <div
                              key={`${day.toISOString()}-${hour}`}
                              className={cn(
                                "min-w-0 space-y-0.5 border-r border-b p-[2px] last:border-r-0",
                                "min-h-[36px]",
                                isToday(day) && "bg-blue-50/30",
                              )}
                            >
                              {daySessions.map((session) => (
                                <SessionCard key={session.id} session={session} />
                              ))}
                            </div>
                          );
                        })}
                      </React.Fragment>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {calendarView === "day" && (
              <div className="bg-white rounded-xl shadow-sm overflow-hidden">
                <div className="grid grid-cols-[60px_1fr]">
                  <div className="border-r border-b" />
                  <div className={cn("py-3 px-4 border-b", isToday(selectedDay) && "bg-blue-50")}>
                    <p className="text-xs text-gray-500 uppercase">{format(selectedDay, "EEEE")}</p>
                    <p
                      className={cn(
                        "text-2xl font-semibold",
                        isToday(selectedDay) ? "text-blue-600" : "text-gray-800",
                      )}
                    >
                      {format(selectedDay, "d")}
                    </p>
                  </div>
                </div>
                <div className="grid grid-cols-[60px_1fr]">
                  {HOURS.map((hour) => {
                    const daySessions = getValidSessionsForDay(selectedDay).filter(
                      (s) => getSessionHour(s.date) === hour,
                    );
                    return (
                      <React.Fragment key={hour}>
                        <div className="border-r border-b min-h-[36px] flex items-start justify-end pr-2 pt-1">
                          <span className="text-[11px] text-gray-400">{formatHourLabel(hour)}</span>
                        </div>
                        <div
                          className={cn(
                            "border-b min-h-[36px] p-[2px] space-y-0.5",
                            isToday(selectedDay) && "bg-blue-50/30",
                          )}
                        >
                          {daySessions.map((session) => (
                            <SessionCard key={session.id} session={session} />
                          ))}
                        </div>
                      </React.Fragment>
                    );
                  })}
                </div>
              </div>
            )}

            {calendarView === "month" && (
              <div className="overflow-x-auto rounded-xl bg-white shadow-sm">
                <div className="min-w-[960px] overflow-hidden rounded-xl">
                  <div className="grid grid-cols-7 border-b">
                    {(["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const).map((d) => (
                      <div
                        key={d}
                        className="border-r py-2 text-center text-xs font-medium uppercase text-gray-500 last:border-r-0"
                      >
                        {t(`scheduleManagement.monthView.dayAbbrev.${d}`)}
                      </div>
                    ))}
                  </div>
                  <div className="grid grid-cols-7">
                    {monthDays.map((day) => {
                      const daySessions = getValidSessionsForDay(day);
                      return (
                        <div
                          key={day.toISOString()}
                          className={cn(
                            "min-h-[100px] min-w-0 border-r border-b p-1 last:border-r-0",
                            !isSameMonth(day, currentWeek) && "bg-gray-50 opacity-50",
                            isToday(day) && "bg-blue-50",
                          )}
                        >
                          <p
                            className={cn(
                              "mb-1 flex h-5 w-5 items-center justify-center rounded-full text-xs font-medium",
                              isToday(day) ? "bg-blue-600 text-white" : "text-gray-600",
                            )}
                          >
                            {format(day, "d")}
                          </p>
                          <div className="space-y-0.5">
                            {daySessions.map((session) => (
                              <div
                                key={session.id}
                                onClick={() => {
                                  setSelectedSession(session);
                                  setIsModalOpen(true);
                                }}
                                className={cn(
                                  "cursor-pointer truncate rounded px-1 py-0.5 text-[10px] flex items-center justify-between gap-1",
                                  session.status === "Complete"
                                    ? "bg-green-100 text-green-800"
                                    : session.status === "Cancelled"
                                      ? "bg-red-100 text-red-800 line-through opacity-80"
                                      : session.status === "Student Did Not Attend"
                                        ? "bg-orange-100 text-orange-800 font-medium"
                                        : session.status === "Unconfirmed"
                                          ? "bg-amber-100 text-amber-800"
                                          : session.isStandalone
                                            ? "bg-purple-100 text-purple-800"
                                            : "bg-blue-100 text-blue-800",
                                )}
                              >
                                <span className="truncate">
                                  {session.tutor?.firstName} / {session.student?.firstName}
                                </span>
                                {session.isFirstSession && (
                                  <span
                                    title={t(
                                      "scheduleManagement.sessionDetailsDialog.firstSessionBadge",
                                    )}
                                    className="shrink-0 text-[8px] font-bold px-1 rounded bg-indigo-200 text-indigo-800"
                                  >
                                    {t("scheduleManagement.firstOrdinal")}
                                  </span>
                                )}
                              </div>
                            ))}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}
          </>
        )}

        <Dialog open={isModalOpen} onOpenChange={setIsModalOpen}>
          <DialogContent>
            <DialogHeader>
              {/* pr-8 keeps the badge clear of the dialog's close button */}
              <div className="flex items-center justify-between pr-8">
                <DialogTitle>{t("scheduleManagement.sessionDetailsDialog.title")}</DialogTitle>
                {selectedSession?.isFirstSession && (
                  <Badge className="bg-indigo-100 text-indigo-800 border-indigo-200 hover:bg-indigo-100 text-xs font-semibold">
                    {t("scheduleManagement.sessionDetailsDialog.firstSessionBadge")}
                  </Badge>
                )}
              </div>
            </DialogHeader>
            {selectedSession && (
              <div className="space-y-4">
                <div>
                  <Label>{t("scheduleManagement.sessionDetailsDialog.statusLabel")}</Label>
                  <Select
                    value={selectedSession?.status}
                    onValueChange={(
                      value: "Active" | "Complete" | "Cancelled" | "Student Did Not Attend",
                    ) => {
                      if (value && selectedSession) {
                        setSelectedSession({
                          ...selectedSession,
                          status: value,
                        });
                      }
                    }}
                  >
                    <SelectTrigger>
                      <SelectValue>
                        {selectedSession?.status
                          ? t(
                              `scheduleManagement.sessionDetailsDialog.statusOptions.${selectedSession.status.toLowerCase()}`,
                            )
                          : t("scheduleManagement.sessionDetailsDialog.statusPlaceholder")}
                      </SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="Active">
                        {t("scheduleManagement.sessionDetailsDialog.statusOptions.active")}
                      </SelectItem>
                      <SelectItem value="Complete">
                        {t("scheduleManagement.sessionDetailsDialog.statusOptions.complete")}
                      </SelectItem>
                      <SelectItem value="Cancelled">
                        {t("scheduleManagement.sessionDetailsDialog.statusOptions.cancelled")}
                      </SelectItem>
                      <SelectItem value="Student Did Not Attend">
                        {t(
                          "scheduleManagement.sessionDetailsDialog.statusOptions.studentDidNotAttend",
                        )}
                      </SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div>
                  <Label>{t("scheduleManagement.sessionDetailsDialog.tutorLabel")}</Label>
                  <Select
                    value={selectedSession.tutor?.id}
                    onValueChange={async (value) => {
                      const selectedTutor = await getProfileWithProfileId(value);
                      if (selectedTutor)
                        setSelectedSession({
                          ...selectedSession,
                          tutor: selectedTutor,
                        });
                    }}
                  >
                    <SelectTrigger>
                      <SelectValue>
                        {selectedSession.tutor
                          ? `${selectedSession.tutor.firstName} ${selectedSession.tutor.lastName}`
                          : t("scheduleManagement.shared.selectATutor")}
                      </SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      {tutors.map(
                        (tutor) =>
                          tutor.status !== "Inactive" && (
                            <SelectItem key={tutor.id} value={tutor.id}>
                              {tutor.firstName} {tutor.lastName}
                            </SelectItem>
                          ),
                      )}
                    </SelectContent>
                  </Select>
                </div>
                <div>
                  <Label>{t("scheduleManagement.sessionDetailsDialog.studentLabel")}</Label>
                  <Select
                    value={selectedSession.student?.id}
                    onValueChange={async (value) => {
                      const selectedStudent = await getProfileWithProfileId(value);
                      if (selectedStudent)
                        setSelectedSession({
                          ...selectedSession,
                          student: selectedStudent,
                        });
                    }}
                  >
                    <SelectTrigger>
                      <SelectValue>
                        {selectedSession.student
                          ? `${selectedSession.student.firstName} ${selectedSession.student.lastName}`
                          : t("scheduleManagement.shared.selectAStudent")}
                      </SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      {students.map(
                        (student) =>
                          student.status !== "Inactive" && (
                            <SelectItem key={student.id} value={student.id}>
                              {student.firstName} {student.lastName}
                            </SelectItem>
                          ),
                      )}
                    </SelectContent>
                  </Select>
                </div>
                <div>
                  <Label>{t("scheduleManagement.sessionDetailsDialog.dateLabel")}</Label>
                  <Input
                    type="datetime-local"
                    defaultValue={format(parseISO(selectedSession.date), "yyyy-MM-dd'T'HH:mm")}
                    onBlur={(e) => {
                      const scheduledDate = new Date(e.target.value);
                      setSelectedSession({
                        ...selectedSession,
                        date: scheduledDate.toISOString(),
                      });
                      checkMeetingAvailabilites(selectedSession as Session);
                    }}
                  />
                </div>

                <div>
                  <Label htmlFor="session-created-at">{ui("createdAt")}</Label>
                  <Input
                    id="session-created-at"
                    type="text"
                    readOnly
                    disabled
                    value={
                      selectedSession?.createdAt
                        ? new Date(selectedSession.createdAt).toLocaleString("en-US", {
                            timeZone: EASTERN_TIMEZONE,
                            year: "numeric",
                            month: "2-digit",
                            day: "2-digit",
                            hour: "2-digit",
                            minute: "2-digit",
                            hour12: true,
                            timeZoneName: "short",
                          })
                        : "N/A"
                    }
                    className="cursor-not-allowed bg-muted text-muted-foreground"
                  />
                </div>
                <div>
                  <Label>{t("scheduleManagement.sessionDetailsDialog.meetingLabel")}</Label>
                  <Select
                    value={selectedSession?.meeting?.id || ""}
                    onValueChange={async (value) =>
                      setSelectedSession({
                        ...selectedSession,
                        meeting: await getMeeting(value),
                      })
                    }
                  >
                    <SelectTrigger>
                      <SelectValue>
                        {selectedSession?.meeting?.name ||
                          t("scheduleManagement.shared.selectAMeeting")}
                      </SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      {meetings.map((meeting) => (
                        <SelectItem
                          key={meeting.id}
                          value={meeting.id}
                          className="flex items-center justify-between"
                        >
                          <span>{meeting.name}</span>
                          <Circle
                            className={`w-2 h-2 ml-2 ${
                              meetingAvailabilityMap[meeting.id] ? "text-green-500" : "text-red-500"
                            } fill-current`}
                          />
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div>
                  <Label className="text-right">
                    {t("scheduleManagement.sessionDetailsDialog.notesLabel")}
                  </Label>
                  <Textarea
                    value={selectedSession?.summary}
                    onChange={(e) =>
                      setSelectedSession({
                        ...selectedSession,
                        summary: e.target.value,
                      })
                    }
                  />
                </div>
                <div className="flex items-center space-x-2 pt-1">
                  <input
                    type="checkbox"
                    id="isFirstSession"
                    checked={Boolean(selectedSession?.isFirstSession)}
                    onChange={(e) =>
                      setSelectedSession({
                        ...selectedSession,
                        isFirstSession: e.target.checked,
                      })
                    }
                    className="h-4 w-4 rounded border-gray-300 text-indigo-600 focus:ring-indigo-500 cursor-pointer"
                  />
                  <Label htmlFor="isFirstSession" className="text-sm font-medium cursor-pointer">
                    {t("scheduleManagement.sessionDetailsDialog.firstSessionBadge")}
                  </Label>
                </div>
                {(() => {
                  const rawSef = (selectedSession as any)?.session_exit_form as
                    string | null | undefined;
                  const sefFlags: string[] = [];
                  if ((selectedSession as any)?.isQuestionOrConcern)
                    sefFlags.push(
                      t("scheduleManagement.sessionDetailsDialog.flags.questionOrConcern"),
                    );
                  if ((selectedSession as any)?.isFirstSession)
                    sefFlags.push(t("scheduleManagement.sessionDetailsDialog.flags.firstSession"));
                  if (selectedSession.status === "Cancelled")
                    sefFlags.push(t("scheduleManagement.sessionDetailsDialog.flags.cancelled"));
                  if (selectedSession.status === "Student Did Not Attend")
                    sefFlags.push(
                      t("scheduleManagement.sessionDetailsDialog.flags.studentDidNotAttend"),
                    );
                  if (selectedSession.status === "Unconfirmed")
                    sefFlags.push(t("scheduleManagement.sessionDetailsDialog.flags.unconfirmed"));
                  let sefReasonText = rawSef ?? "";
                  if (rawSef && rawSef.trim().startsWith("{")) {
                    try {
                      const parsed = JSON.parse(rawSef) as any;
                      sefReasonText =
                        parsed?.reason ?? parsed?.notes ?? parsed?.exitReason ?? rawSef;
                      const extraFlags = parsed?.boxes ?? parsed?.flags ?? parsed?.options;
                      if (Array.isArray(extraFlags)) {
                        extraFlags
                          .filter((x) => typeof x === "string")
                          .forEach((x) => sefFlags.push(x));
                      }
                    } catch {
                      // raw text fine
                    }
                  }
                  return (
                    <div>
                      {selectedSession.subject && (
                        <p className="text-sm mb-2">
                          {t("scheduleManagement.sessionDetailsDialog.subjectLabel", {
                            subject: selectedSession.subject,
                          })}
                        </p>
                      )}
                      <Label>{t("scheduleManagement.sessionDetailsDialog.sefReasonLabel")}</Label>
                      <Textarea
                        readOnly
                        value={sefReasonText || ""}
                        placeholder={t(
                          "scheduleManagement.sessionDetailsDialog.sefReasonPlaceholder",
                        )}
                      />
                      <p className="text-xs text-gray-500 mt-1">
                        {t("scheduleManagement.sessionDetailsDialog.sefBoxesLabel", {
                          boxes: sefFlags.length
                            ? sefFlags.join(", ")
                            : t("scheduleManagement.sessionDetailsDialog.sefBoxesNone"),
                        })}
                      </p>
                    </div>
                  );
                })()}
                <div className="flex flex-col gap-3">
                  <Link
                    href={`/dashboard/session/${selectedSession.id}/participation${
                      selectedSession.enrollmentId
                        ? `?enrollmentId=${selectedSession.enrollmentId}`
                        : ""
                    }`}
                    className="w-full"
                  >
                    <Button variant="outline" className="w-full">
                      <Users className="mr-2 h-4 w-4" />
                      {t("scheduleManagement.sessionDetailsDialog.viewParticipation")}
                    </Button>
                  </Link>
                  <div className="flex flex-row justify-between">
                    <Button
                      disabled={isCheckingMeetingAvailability}
                      onClick={() => handleUpdateSession(selectedSession)}
                    >
                      {isCheckingMeetingAvailability ? (
                        <>
                          {t(
                            "scheduleManagement.sessionDetailsDialog.checkingAvailableMeetingLinks",
                          )}
                          <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                        </>
                      ) : (
                        t("scheduleManagement.sessionDetailsDialog.updateSession")
                      )}
                    </Button>
                    <Button
                      variant="destructive"
                      onClick={() => handleRemoveSession(selectedSession.id)}
                    >
                      {t("scheduleManagement.sessionDetailsDialog.deleteSession")}
                    </Button>
                  </div>
                </div>
              </div>
            )}
          </DialogContent>
        </Dialog>
      </div>
    </>
  );
};

export default Schedule;
