"use client";
import React, { use, useState, useEffect, useMemo } from "react";
import { useTranslations } from "next-intl";
import {
  AlarmClockMinus,
  MessageCircleIcon,
  MoreHorizontal,
  Pause,
  Play,
  Search,
} from "lucide-react";
import { formatDateAdmin, formatDateUTC, formatSessionDuration } from "@/lib/utils";
import {
  ChevronsLeft,
  ChevronsRight,
  ChevronLeft,
  ChevronRight,
  Plus,
  Edit,
  Trash,
  RefreshCw,
  ChevronsUpDown,
  Copy,
  Activity,
} from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { getAllEnrollments, getAllProfiles, getMeetings } from "@/lib/actions/admin.actions";
import { addEnrollment } from "@/lib/actions/enrollment/server.actions";
import {
  removeEnrollment,
  setEnrollmentPaused,
  updateEnrollment,
} from "@/lib/actions/enrollment/server.actions";
import { Enrollment, Profile, Event, Meeting, Availability } from "@/types";
import toast from "react-hot-toast";
import { getErrorMessage } from "@/lib/utils/error";
import AvailabilityFormat from "@/components/student/AvailabilityFormat";
import { z } from "zod";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { checkAvailableMeetingForEnrollments } from "@/lib/actions/meeting/client.actions";
import { getEnrollmentMeetingSlots } from "@/lib/actions/meeting/occupancy.server.actions";
import { WeeklyMeetingSchedule } from "@/types/meeting";
import { formatDateServer } from "@/lib/actions/utils.server.actions";
import { QueryClient } from "@tanstack/react-query";
import { getEnrollmentAvailability, getEnrollmentScheduleFields } from "@/lib/enrollment-schedule";
import EnrollmentFormDialog from "@/components/shared/enrollment/EnrollmentFormDialog";
import DeleteEnrollmentDialog from "@/components/shared/enrollment/DeleteEnrollmentDialog";
import { LoadMoreButton } from "@/components/ui/load-more-button";
import { useLoadMore } from "@/hooks/useLoadMore";
import { ResponsiveList, ResponsiveListColumn } from "@/components/ui/responsive-list";
// import Availability from "@/components/student/AvailabilityFormat";

const DAYS_OF_WEEK = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

const timeToMinutes = (time?: string | null) => {
  if (!time) return null;

  const match = /^(\d{1,2}):(\d{2})$/.exec(time);
  if (!match) return null;

  const hours = Number(match[1]);
  const minutes = Number(match[2]);

  if (hours < 0 || hours > 23 || minutes < 0 || minutes > 59) {
    return null;
  }

  return hours * 60 + minutes;
};

const enrollmentMatchesTimeFilter = (
  enrollment: Enrollment,
  dayFilter: string,
  startFilter: string,
  endFilter: string,
) => {
  const hasDayFilter = dayFilter !== "all";
  const filterStart = timeToMinutes(startFilter);
  const filterEnd = timeToMinutes(endFilter);
  const hasTimeFilter = filterStart !== null || filterEnd !== null;

  if (!hasDayFilter && !hasTimeFilter) return true;

  const { day, startTime, endTime } = enrollment;

  if (hasDayFilter && day !== dayFilter) return false;
  if (!hasTimeFilter) return true;

  const enrollmentStart = timeToMinutes(startTime);
  const enrollmentEnd = timeToMinutes(endTime);
  if (enrollmentStart === null || enrollmentEnd === null) return false;

  const rangeStart = filterStart ?? 0;
  const rangeEnd = filterEnd ?? 24 * 60;
  if (rangeStart >= rangeEnd) return false;

  return enrollmentStart < rangeEnd && enrollmentEnd > rangeStart;
};

const EnrollmentList = ({
  enrollmentsPromise,
  meetingsPromise,
  studentsPromise,
  tutorsPromise,
  weeklySchedulesPromise,
}: any) => {
  const t = useTranslations("adminEnrollments");
  const tFrequency = useTranslations("adminEnrollments.frequency");

  const durationSchema = z.object({
    duration: z.coerce
      .number()
      .int()
      .positive(t("validation.durationPositive"))
      .min(0, t("validation.durationMin")),
  });

  const combinedPromise = useMemo(
    () =>
      Promise.all([
        enrollmentsPromise,
        meetingsPromise,
        studentsPromise,
        tutorsPromise,
        weeklySchedulesPromise,
      ]),
    [enrollmentsPromise, meetingsPromise, studentsPromise, tutorsPromise, weeklySchedulesPromise],
  );

  const [
    initialEnrollments,
    initialMeetings,
    initialStudents,
    initialTutors,
    initialWeeklySchedules,
  ] = use(combinedPromise);

  const [enrollments, setEnrollments] = useState<Enrollment[]>(initialEnrollments);
  const [filteredEnrollments, setFilteredEnrollments] = useState<Enrollment[]>(initialEnrollments);
  const [students, setStudents] = useState<Profile[]>(initialStudents);
  const [tutors, setTutors] = useState<Profile[]>(initialTutors);
  const [meetings, setMeetings] = useState<Meeting[]>(initialMeetings);

  const [open, setOpen] = React.useState(false);
  const [value, setValue] = React.useState("");

  const [selectedTutorId, setSelectedTutorId] = useState("");
  const [selectedStudentId, setSelectedStudentId] = useState("");

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [currentPage, setCurrentPage] = useState(1);
  const [rowsPerPage, setRowsPerPage] = useState(10);
  const [filterValue, setFilterValue] = useState("");
  const [timeFilterDay, setTimeFilterDay] = useState("all");
  const [timeFilterStart, setTimeFilterStart] = useState("");
  const [timeFilterEnd, setTimeFilterEnd] = useState("");
  const [zoomLinkFilter, setZoomLinkFilter] = useState("all");
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [isEditModalOpen, setIsEditModalOpen] = useState(false);
  const [isDeleteModalOpen, setIsDeleteModalOpen] = useState(false);
  const [isSEFWarningOpen, setIsSEFWarningOpen] = useState(false);
  const [isCheckingMeetingAvailability, setIsCheckingMeetingAvailability] = useState(false);
  const [selectedEnrollment, setSelectedEnrollment] = useState<Enrollment | null>(null);
  const [newEnrollment, setNewEnrollment] = useState<Omit<Enrollment, "id" | "createdAt">>({
    student: {} as Profile, // Initialize as an empty Profile
    tutor: {} as Profile, // Initialize as an empty Profile
    summary: "",
    startDate: "",
    endDate: null,
    day: null,
    startTime: null,
    endTime: null,
    meetingId: "",
    paused: false,
    duration: 1,
    frequency: "weekly",
  });
  const [availabilityList, setAvailabilityList] = useState<Availability[]>([]);
  const [meetingAvailability, setMeetingAvailability] = useState<{
    [key: string]: boolean;
  }>({});
  const weeklySchedules: WeeklyMeetingSchedule[] = initialWeeklySchedules ?? [];

  const [hoursError, setHoursError] = useState<string | null>(null);
  const [editHoursError, setEditHoursError] = useState<string | null>(null);
  const [minutesError, setMinutesError] = useState<string | null>(null);
  const [editMinutesError, setEditMinutesError] = useState<string | null>();

  const [hours, setHours] = useState(1);
  const [minutes, setMinutes] = useState(0);
  const router = useRouter();

  useEffect(() => {
    const filtered = enrollments.filter((enrollment) => {
      const searchTerm = filterValue.toLowerCase().trim();

      const studentFirstName = enrollment.student?.firstName?.toLowerCase() || "";
      const studentLastName = enrollment.student?.lastName?.toLowerCase() || "";
      const studentEmail = enrollment.student?.email?.toLowerCase() || "";

      const tutorFirstName = enrollment.tutor?.firstName?.toLowerCase() || "";
      const tutorLastName = enrollment.tutor?.lastName?.toLowerCase() || "";
      const tutorEmail = enrollment.tutor?.email?.toLowerCase() || "";

      const matchesSearch =
        !searchTerm ||
        studentFirstName.includes(searchTerm) ||
        studentLastName.includes(searchTerm) ||
        studentEmail.includes(searchTerm) ||
        tutorFirstName.includes(searchTerm) ||
        tutorLastName.includes(searchTerm) ||
        tutorEmail.includes(searchTerm) ||
        (studentFirstName + " " + studentLastName).includes(searchTerm) ||
        (tutorFirstName + " " + tutorLastName).includes(searchTerm);

      const matchesZoomLink =
        zoomLinkFilter === "all" ||
        (zoomLinkFilter === "none"
          ? !enrollment.meetingId
          : String(enrollment.meetingId) === zoomLinkFilter);

      return (
        matchesSearch &&
        matchesZoomLink &&
        enrollmentMatchesTimeFilter(enrollment, timeFilterDay, timeFilterStart, timeFilterEnd)
      );
    });
    setFilteredEnrollments(filtered);
    setCurrentPage(1);
  }, [filterValue, enrollments, timeFilterDay, timeFilterStart, timeFilterEnd, zoomLinkFilter]);

  const normalizeText = (text: string) => text.toLowerCase().trim();

  const checkMeetingAvailabilities = async (
    enroll: Omit<Enrollment, "id" | "createdAt"> & { id?: string },
  ) => {
    setIsCheckingMeetingAvailability(true);

    // Read every booking through the same query the server-side room guard uses, rather
    // than the (paginated) list on screen, and leave out the enrollment being edited.
    try {
      const slots = await getEnrollmentMeetingSlots();
      const updatedMeetingAvailability = await checkAvailableMeetingForEnrollments(
        enroll,
        slots.filter((slot) => slot.id !== enroll.id),
        meetings,
        weeklySchedules,
      );
      setIsCheckingMeetingAvailability(false);
      setMeetingAvailability(updatedMeetingAvailability);
    } catch (error) {
      // Stays in the checking state so a room can't be picked without a successful check.
      console.error("Failed to check meeting availability:", error);
      toast.error(t("toasts.meetingAvailabilityError"));
    }
  };

  const fetchMeetings = async () => {
    try {
      const fetchedMeetings = await getMeetings();
      if (fetchedMeetings) {
        setMeetings(fetchedMeetings);
      }
    } catch (error) {
      console.error("Failed to fetch meetings:", error);
      toast.error(t("toasts.meetingsLoadError"));
    }
  };

  const fetchEnrollments = async () => {
    try {
      setLoading(true);
      setError(null);

      const enrollmentsData = await getAllEnrollments();
      if (!enrollmentsData) throw new Error(t("toasts.noEnrollmentsFound"));

      const sortedEnrollments = enrollmentsData.sort(
        (a, b) => new Date(b.startDate).getTime() - new Date(a.startDate).getTime(),
      );

      setEnrollments(sortedEnrollments);
      setFilteredEnrollments(sortedEnrollments);
    } catch (error) {
      console.error("Error fetching enrollment data:", error);
      setError(error instanceof Error ? error.message : t("toasts.fetchEnrollmentsUnknownError"));
      setIsCheckingMeetingAvailability(true); // Ensures that new enrollments are not accidentally added when unable to check for available meeting links
    } finally {
      setLoading(false);
    }
  };

  const totalPages = Math.ceil(filteredEnrollments.length / rowsPerPage);

  const handlePageChange = (newPage: number) => {
    setCurrentPage(newPage);
  };

  const handleRowsPerPageChange = (value: string) => {
    setRowsPerPage(parseInt(value));
    setCurrentPage(1);
  };

  const paginatedEnrollments = filteredEnrollments.slice(
    (currentPage - 1) * rowsPerPage,
    currentPage * rowsPerPage,
  );

  const {
    visibleItems: visibleEnrollments,
    hasMore: hasMoreEnrollments,
    loadMore: loadMoreEnrollments,
  } = useLoadMore(filteredEnrollments);

  const calculateDuration = (hours: number, minutes: number) => {
    return parseFloat((hours + minutes / 60.0).toFixed(2));
  };

  const validateDuration = (value: string, isEdit: boolean = false, unit: "hours" | "minutes") => {
    try {
      durationSchema.parse({ duration: value });
      if (isEdit) {
        unit == "hours" ? setEditHoursError(null) : setEditMinutesError(null);
      } else {
        unit == "hours" ? setHoursError(null) : setMinutesError(null);
      }
      return true;
    } catch (error) {
      if (error instanceof z.ZodError) {
        const errorMessage = error.errors[0]?.message || t("validation.durationInvalid");
        if (isEdit) {
          unit == "hours" ? setEditHoursError(errorMessage) : setEditMinutesError(errorMessage);
        } else {
          unit == "hours" ? setHoursError(errorMessage) : setMinutesError(errorMessage);
        }
      }
    }
  };

  const handleInputChange = (e: { target: { name: string; value: string } }) => {
    const { name, value } = e.target;

    if (name === "hours") {
      const numericValue = value.replace(/[^0-9]/g, "");
      const newHours = numericValue ? parseFloat(numericValue) : 0;

      const newDuration = calculateDuration(newHours, minutes);
      setHours(newHours);

      if (isEditModalOpen) {
        validateDuration(numericValue, true, "hours");
        setSelectedEnrollment((prev) => (prev ? { ...prev, duration: newDuration || 0 } : null));
      } else {
        validateDuration(numericValue, false, "hours");
        setNewEnrollment((prev) => ({
          ...prev,
          duration: newDuration || 0,
        }));
      }
      return;
    }

    if (name == "minutes") {
      const numericValue = value.replace(/[^0-9]/g, "");
      const newMinutes = numericValue ? parseFloat(numericValue) : 0;

      const newDuration = calculateDuration(hours, newMinutes);
      setMinutes(newMinutes);

      if (selectedEnrollment) {
        validateDuration(numericValue, true, "minutes");
        setSelectedEnrollment((prev) => (prev ? { ...prev, duration: newDuration || 0 } : null));
      } else {
        validateDuration(numericValue, false, "minutes");
        setNewEnrollment((prev) => ({
          ...prev,
          duration: newDuration || 0,
        }));
      }
      return;
    }

    // Helper function to handle nested updates
    const handleNestedChange = (obj: any, key: string, value: any) => {
      const keys = key.split("."); // Split key by dot notation (e.g., 'tutor.id')
      let temp = obj;

      keys.forEach((k, index) => {
        if (index === keys.length - 1) {
          // Final key, update its value
          temp[k] = value;
        } else {
          // Traverse nested objects
          temp[k] = temp[k] || {};
          temp = temp[k];
        }
      });

      return { ...obj };
    };

    if (selectedEnrollment) {
      setSelectedEnrollment((prevState) => handleNestedChange({ ...prevState }, name, value));
    } else {
      setNewEnrollment((prevState) => handleNestedChange({ ...prevState }, name, value));
    }
  };

  const handleInputSelectionChange = (value: string, type: "add" | "edit") => {
    const frequency = value as Enrollment["frequency"];
    {
      type === "add"
        ? setNewEnrollment((prev) => ({ ...prev, frequency }))
        : setSelectedEnrollment((prev) => (prev ? { ...prev, frequency } : null));
    }
  };

  const handleAvailabilityChange = (availability: Availability[], type: "add" | "edit") => {
    const scheduleFields = getEnrollmentScheduleFields(availability[0]);

    if (type === "add") {
      setAvailabilityList(availability);
      setNewEnrollment((prev) => ({
        ...prev,
        ...scheduleFields,
      }));
      return;
    }

    setSelectedEnrollment((prev) =>
      prev
        ? {
            ...prev,
            ...scheduleFields,
          }
        : null,
    );
  };

  const handleStudentSelect = (student: Profile) => {
    setSelectedStudentId(student.id);
    handleInputChange({ target: { name: "student.id", value: student.id } });
  };

  const handleTutorSelect = (tutor: Profile) => {
    setSelectedTutorId(tutor.id);
    handleInputChange({ target: { name: "tutor.id", value: tutor.id } });
  };

  const handleAddEnrollment = async () => {
    try {
      const addedEnrollment = await addEnrollment(newEnrollment);
      if (addedEnrollment) {
        setEnrollments([{ ...addedEnrollment, paused: false }, ...enrollments]);
        setIsAddModalOpen(false);
        resetNewEnrollment();
        setSelectedTutorId("");
        setSelectedStudentId("");
        setAvailabilityList([]);
        toast.success(t("toasts.addSuccess"));
      }
    } catch (error) {
      console.error("Error adding enrollment:", error);
      toast.error(getErrorMessage(error, t("toasts.addErrorFallback")));
    }
  };

  const handleUpdateEnrollment = async () => {
    if (selectedEnrollment) {
      try {
        const updatedEnrollment = await updateEnrollment(selectedEnrollment);
        if (updatedEnrollment) {
          setEnrollments(
            enrollments.map((e: Enrollment) =>
              e.id === updatedEnrollment.id ? updatedEnrollment : e,
            ) as Enrollment[],
          ); // Explicitly cast as Enrollment[]
        }
        setIsEditModalOpen(false);
        setSelectedEnrollment(null);
        toast.success(t("toasts.updateSuccess"));
        fetchEnrollments(); // reload Enrollments
      } catch (error) {
        console.error("Error updating enrollment:", error);
        toast.error(t("toasts.updateError"));
      }
    }
  };

  const handleDeleteEnrollment = async () => {
    if (selectedEnrollment) {
      try {
        await removeEnrollment(selectedEnrollment.id);
        setEnrollments(enrollments.filter((e) => e.id !== selectedEnrollment.id));
        setIsDeleteModalOpen(false);
        setSelectedEnrollment(null);
        toast.success(t("toasts.deleteSuccess"));
      } catch (error) {
        console.error("Error deleting enrollment:", error);
        toast.error(t("toasts.deleteError"));
      }
    }
  };

  const resetNewEnrollment = () => {
    setNewEnrollment({
      student: {} as Profile,
      tutor: {} as Profile,
      summary: "",
      startDate: "",
      endDate: null,
      day: null,
      startTime: null,
      endTime: null,
      meetingId: "",
      paused: false,
      duration: 1,
      frequency: "weekly",
    });
  };

  // Enrollments with a pause/resume request in flight; their menu item is disabled so two
  // requests for the same row can't race each other or roll back a newer state.
  const [pendingPauseIds, setPendingPauseIds] = useState<Set<string>>(new Set());

  const handleSetPaused = async (enrollmentId: string, paused: boolean) => {
    const setRowPaused = (value: boolean) =>
      setEnrollments((prev) =>
        prev.map((enrollment) =>
          enrollment.id === enrollmentId ? { ...enrollment, paused: value } : enrollment,
        ),
      );
    const setPending = (pending: boolean) =>
      setPendingPauseIds((prev) => {
        const next = new Set(prev);
        if (pending) next.add(enrollmentId);
        else next.delete(enrollmentId);
        return next;
      });

    setPending(true);
    setRowPaused(paused);
    try {
      const { error } = await setEnrollmentPaused(enrollmentId, paused);
      if (error) {
        setRowPaused(!paused);
        toast.error(error);
        return;
      }
      toast.success(paused ? t("toasts.paused") : t("toasts.resumed"));
    } catch (error) {
      console.error("Unable to pause/resume enrollment", error);
      setRowPaused(!paused);
      toast.error(getErrorMessage(error, t("toasts.statusUpdateErrorFallback")));
    } finally {
      setPending(false);
    }
  };
  const handleCopyMeetingLink = (meetingId: string) => {
    const meeting = meetings.find((m) => String(m.id) === String(meetingId));

    if (!meeting) {
      toast.error(t("toasts.meetingNotFound"));
      return;
    }

    const url = meeting.link;

    if (!url) {
      toast.error(t("toasts.noZoomLink"));
      return;
    }

    navigator.clipboard
      .writeText(url)
      .then(() => toast.success(t("toasts.meetingLinkCopied")))
      .catch(() => toast.error(t("toasts.copyLinkFailed")));
  };

  const renderOptionsMenu = (enrollment: Enrollment) => (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" aria-label={t("table.moreOptions")}>
          <MoreHorizontal className="h-4 w-4" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem
          disabled={pendingPauseIds.has(enrollment.id)}
          onSelect={() => handleSetPaused(enrollment.id, !enrollment.paused)}
        >
          {enrollment.paused ? (
            <>
              <Play className="mr-2 h-4 w-4" />
              {t("table.resumeEnrollment")}
            </>
          ) : (
            <>
              <Pause className="mr-2 h-4 w-4" />
              {t("table.pauseEnrollment")}
            </>
          )}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );

  const renderPausedBadge = (enrollment: Enrollment, className?: string) =>
    enrollment.paused ? (
      <Badge variant="destructive" className={className}>
        {t("table.statusPaused")}
      </Badge>
    ) : null;

  const renderActivityButton = (enrollment: Enrollment) => (
    <Button variant="outline" size="sm" className="gap-2" asChild>
      <Link href={`/dashboard/enrollments/${enrollment.id}/activity`}>
        <Activity className="h-4 w-4" />
        {t("table.activity")}
      </Link>
    </Button>
  );

  const columns: ResponsiveListColumn<Enrollment>[] = [
    {
      key: "student",
      header: t("table.columns.student"),
      cell: (enrollment) => (
        <span className="inline-flex items-center whitespace-nowrap">
          {enrollment.student?.firstName} {enrollment.student?.lastName}
          {renderPausedBadge(enrollment, "ml-2")}
        </span>
      ),
      mobileCell: null,
    },
    {
      key: "tutor",
      header: t("table.columns.tutor"),
      cell: (enrollment) => `${enrollment.tutor?.firstName} ${enrollment.tutor?.lastName}`,
      mobileCell: null,
    },
    {
      key: "availability",
      header: t("table.columns.availability"),
      cell: (enrollment) => (
        <AvailabilityFormat availability={getEnrollmentAvailability(enrollment)} card={false} />
      ),
      cellClassName: "colspan-[40px]",
    },
    {
      key: "summary",
      header: t("table.columns.summary"),
      cell: (enrollment) => enrollment.summary,
      mobileLabel: t("table.columns.summary"),
      mobileGroup: "details",
    },
    {
      key: "startDate",
      header: t("table.columns.startDate"),
      cell: (enrollment) =>
        formatDateUTC(enrollment.startDate, { includeTime: false, includeDate: true }),
      mobileLabel: t("table.columns.startDate"),
      mobileGroup: "details",
    },
    {
      key: "meetingLink",
      header: t("table.columns.meetingLink"),
      cell: (enrollment) => {
        const meeting = meetings.find((m) => String(m.id) === String(enrollment.meetingId));
        if (!meeting) return t("table.noMeetingLink");
        return (
          <button
            type="button"
            onClick={() => handleCopyMeetingLink(meeting.id)}
            className="relative inline-flex items-center group cursor-pointer"
          >
            <span className="underline text-black-600 transition-opacity duration-150 group-hover:opacity-0">
              {meeting.name}
            </span>
            <Copy
              className="
                absolute
                left-1/2 -translate-x-1/2
                w-4 h-4
                text-gray-700
                opacity-0
                transition-opacity duration-150
                group-hover:opacity-100
                pointer-events-none
              "
            />
          </button>
        );
      },
      mobileLabel: t("table.columns.meetingLink"),
      mobileGroup: "details",
      mobileCell: (enrollment) => {
        const meeting = meetings.find((m) => String(m.id) === String(enrollment.meetingId));
        if (!meeting) return t("table.noMeetingLink");
        return (
          <button
            type="button"
            onClick={() => handleCopyMeetingLink(meeting.id)}
            className="underline text-black-600"
          >
            {meeting.name}
          </button>
        );
      },
    },
    {
      key: "duration",
      header: t("table.columns.duration"),
      cell: (enrollment) =>
        `${formatSessionDuration(enrollment.duration)} ${t("table.durationUnit")}`,
      mobileLabel: t("table.columns.duration"),
      mobileGroup: "details",
    },
    {
      key: "frequency",
      header: t("table.columns.frequency"),
      cell: (enrollment) => (enrollment.frequency ? tFrequency(enrollment.frequency) : ""),
      mobileLabel: t("table.columns.frequency"),
      mobileGroup: "details",
    },
    {
      key: "actions",
      header: t("table.columns.actions"),
      cell: (enrollment) => (
        <div className="flex items-center whitespace-nowrap">
          <Button
            variant="ghost"
            size="icon"
            onClick={() => {
              setSelectedEnrollment(enrollment);
              setSelectedStudentId(enrollment.student?.id ?? "");
              setSelectedTutorId(enrollment.tutor?.id ?? "");
              setIsEditModalOpen(true);
            }}
          >
            <Edit className="h-4 w-4" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            onClick={() => {
              setSelectedEnrollment(enrollment);
              setIsSEFWarningOpen(true);
            }}
          >
            <Trash className="h-4 w-4" />
          </Button>
          {renderOptionsMenu(enrollment)}
        </div>
      ),
      mobileCell: null,
    },
    {
      key: "activity",
      header: t("table.columns.activity"),
      cell: (enrollment) => renderActivityButton(enrollment),
      mobileCell: null,
    },
    {
      key: "chat",
      header: t("table.columns.chat"),
      cell: (enrollment) => (
        <Button
          className="gap-2"
          onClick={() => router.push(`/dashboard/enrollment/${enrollment.id}/chat`)}
          variant="outline"
        >
          {t("table.viewChat")}
          <MessageCircleIcon />
        </Button>
      ),
      mobileCell: null,
    },
  ];

  const renderMobileEnrollmentFooter = (enrollment: Enrollment) => (
    <div className="flex flex-wrap items-center gap-2 pt-1">
      {renderActivityButton(enrollment)}
      <Button
        className="gap-2"
        size="sm"
        onClick={() => router.push(`/dashboard/enrollment/${enrollment.id}/chat`)}
        variant="outline"
      >
        <MessageCircleIcon className="h-4 w-4" />
        {t("table.viewChat")}
      </Button>
    </div>
  );

  return (
    <>
      {" "}
      <div className="flex space-x-6">
        <div className="flex-grow min-w-0 bg-white rounded-lg shadow p-6">
          <div className="flex justify-between items-center mb-4">
            <div className="flex flex-wrap items-center gap-2">
              <Input
                type="text"
                placeholder={t("filters.searchPlaceholder")}
                className="w-64"
                value={filterValue}
                onChange={(e) => setFilterValue(e.target.value)}
              />
              <Select value={timeFilterDay} onValueChange={setTimeFilterDay}>
                <SelectTrigger className="w-[140px]" aria-label={t("filters.byDay")}>
                  <SelectValue placeholder={t("filters.anyDay")} />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">{t("filters.anyDay")}</SelectItem>
                  {DAYS_OF_WEEK.map((day) => (
                    <SelectItem key={day} value={day}>
                      {day}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Input
                type="time"
                aria-label={t("filters.timeFromLabel")}
                title={t("filters.timeFromTitle")}
                className="w-[120px]"
                value={timeFilterStart}
                onChange={(e) => setTimeFilterStart(e.target.value)}
              />
              <Input
                type="time"
                aria-label={t("filters.timeToLabel")}
                title={t("filters.timeToTitle")}
                className="w-[120px]"
                value={timeFilterEnd}
                onChange={(e) => setTimeFilterEnd(e.target.value)}
              />
              <Select value={zoomLinkFilter} onValueChange={setZoomLinkFilter}>
                <SelectTrigger className="w-[180px]" aria-label={t("filters.byZoomLink")}>
                  <SelectValue placeholder={t("filters.anyZoomLink")} />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">{t("filters.anyZoomLink")}</SelectItem>
                  <SelectItem value="none">{t("filters.noZoomLink")}</SelectItem>
                  {meetings.map((meeting) => (
                    <SelectItem key={meeting.id} value={String(meeting.id)}>
                      {meeting.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {(filterValue ||
                timeFilterDay !== "all" ||
                timeFilterStart ||
                timeFilterEnd ||
                zoomLinkFilter !== "all") && (
                <Button
                  variant="outline"
                  onClick={() => {
                    setFilterValue("");
                    setTimeFilterDay("all");
                    setTimeFilterStart("");
                    setTimeFilterEnd("");
                    setZoomLinkFilter("all");
                  }}
                >
                  {t("filters.clear")}
                </Button>
              )}
              <Dialog open={isAddModalOpen} onOpenChange={setIsAddModalOpen}>
                <DialogTrigger asChild>
                  <Button>
                    <Plus className="mr-2 h-4 w-4" /> {t("actions.addEnrollment")}
                  </Button>
                </DialogTrigger>
                <EnrollmentFormDialog
                  mode="add"
                  context="admin"
                  enrollment={newEnrollment}
                  onInputChange={handleInputChange}
                  onFrequencyChange={(value) => handleInputSelectionChange(value, "add")}
                  availabilityList={availabilityList}
                  onAvailabilityChange={(availability) =>
                    handleAvailabilityChange(availability, "add")
                  }
                  students={students}
                  selectedStudentId={selectedStudentId}
                  onStudentSelect={handleStudentSelect}
                  tutors={tutors}
                  selectedTutorId={selectedTutorId}
                  onTutorSelect={handleTutorSelect}
                  meetings={meetings}
                  meetingAvailability={meetingAvailability}
                  isCheckingMeetingAvailability={isCheckingMeetingAvailability}
                  onMeetingDropdownOpen={() => checkMeetingAvailabilities(newEnrollment)}
                  onSubmit={handleAddEnrollment}
                />
              </Dialog>
            </div>
          </div>
          <ResponsiveList
            desktopWrapperClassName="overflow-x-auto"
            columns={columns}
            rows={paginatedEnrollments}
            mobileRows={visibleEnrollments}
            rowKey={(enrollment) => enrollment.id}
            mobileTitle={(enrollment) => (
              <span className="inline-flex flex-wrap items-center gap-2">
                {enrollment.student?.firstName} {enrollment.student?.lastName}
                {renderPausedBadge(enrollment)}
              </span>
            )}
            mobileSubtitle={(enrollment) =>
              `with ${enrollment.tutor?.firstName} ${enrollment.tutor?.lastName}`
            }
            mobileAction={(enrollment) => (
              <div className="flex gap-1">
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={() => {
                    setSelectedEnrollment(enrollment);
                    setSelectedStudentId(enrollment.student?.id ?? "");
                    setSelectedTutorId(enrollment.tutor?.id ?? "");
                    setIsEditModalOpen(true);
                  }}
                >
                  <Edit className="h-4 w-4" />
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={() => {
                    setSelectedEnrollment(enrollment);
                    setIsSEFWarningOpen(true);
                  }}
                >
                  <Trash className="h-4 w-4" />
                </Button>
                {renderOptionsMenu(enrollment)}
              </div>
            )}
            mobileCardFooter={(enrollment) => renderMobileEnrollmentFooter(enrollment)}
            mobileFooter={
              <LoadMoreButton hasMore={hasMoreEnrollments} onClick={loadMoreEnrollments} />
            }
          />
          <div className="hidden md:flex justify-between mt-4">
            <span>{t("table.rowsTotal", { count: filteredEnrollments.length })}</span>
            <div className="flex items-center space-x-2">
              <span>{t("table.rowsPerPage")}</span>
              <Select value={rowsPerPage.toString()} onValueChange={handleRowsPerPageChange}>
                <SelectTrigger className="w-[70px]">
                  <SelectValue placeholder={rowsPerPage.toString()} />
                </SelectTrigger>
                <SelectContent>
                  {[10, 20, 50].map((value) => (
                    <SelectItem key={value} value={value.toString()}>
                      {value}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <span>{t("table.pageOf", { current: currentPage, total: totalPages })}</span>
              <div className="flex space-x-1">
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={() => handlePageChange(1)}
                  disabled={currentPage === 1}
                >
                  <ChevronsLeft className="h-4 w-4" />
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={() => handlePageChange(currentPage - 1)}
                  disabled={currentPage === 1}
                >
                  <ChevronLeft className="h-4 w-4" />
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={() => handlePageChange(currentPage + 1)}
                  disabled={currentPage === totalPages}
                >
                  <ChevronRight className="h-4 w-4" />
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={() => handlePageChange(totalPages)}
                  disabled={currentPage === totalPages}
                >
                  <ChevronsRight className="h-4 w-4" />
                </Button>
              </div>
            </div>
          </div>
        </div>
      </div>
      {/* Edit Enrollment Modal */}
      <Dialog open={isEditModalOpen} onOpenChange={setIsEditModalOpen}>
        <EnrollmentFormDialog
          mode="edit"
          context="admin"
          enrollment={selectedEnrollment}
          onInputChange={handleInputChange}
          onFrequencyChange={(value) => handleInputSelectionChange(value, "edit")}
          availabilityList={selectedEnrollment ? getEnrollmentAvailability(selectedEnrollment) : []}
          onAvailabilityChange={(availability) => handleAvailabilityChange(availability, "edit")}
          students={students}
          selectedStudentId={selectedStudentId}
          onStudentSelect={handleStudentSelect}
          tutors={tutors}
          selectedTutorId={selectedTutorId}
          onTutorSelect={handleTutorSelect}
          meetings={meetings}
          meetingAvailability={meetingAvailability}
          isCheckingMeetingAvailability={isCheckingMeetingAvailability}
          onMeetingDropdownOpen={() =>
            selectedEnrollment && checkMeetingAvailabilities(selectedEnrollment)
          }
          onSubmit={handleUpdateEnrollment}
        />
      </Dialog>
      {/* SEF Warning Modal: shown before the delete confirmation */}
      <Dialog open={isSEFWarningOpen} onOpenChange={setIsSEFWarningOpen}>
        <DialogContent className="sm:max-w-[500px]">
          <DialogHeader>
            <DialogTitle>{t("dialogs.sefWarning.title")}</DialogTitle>
            <DialogDescription>{t("dialogs.sefWarning.description")}</DialogDescription>
          </DialogHeader>
          <div className="py-4">
            <p className="text-yellow-600 font-medium">{t("dialogs.sefWarning.message")}</p>
          </div>
          <div className="flex justify-end space-x-2">
            <Button variant="outline" onClick={() => setIsSEFWarningOpen(false)}>
              {t("dialogs.sefWarning.goBack")}
            </Button>
            <Button
              onClick={() => {
                setIsSEFWarningOpen(false);
                setIsDeleteModalOpen(true);
              }}
            >
              {t("dialogs.sefWarning.continue")}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
      {/* Delete Enrollment Modal */}
      <Dialog open={isDeleteModalOpen} onOpenChange={setIsDeleteModalOpen}>
        <DeleteEnrollmentDialog
          enrollment={selectedEnrollment}
          onCancel={() => setIsDeleteModalOpen(false)}
          onConfirm={handleDeleteEnrollment}
        />
      </Dialog>
      {loading && <p>{t("table.loading")}</p>}
      {error && <p className="text-red-500">{t("table.errorPrefix", { message: error })}</p>}
    </>
  );
};

export default EnrollmentList;
