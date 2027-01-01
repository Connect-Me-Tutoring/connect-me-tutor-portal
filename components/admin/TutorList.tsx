"use client";
import { useSubHotline } from "@/hooks/useSubHotline";
import React, { useState, useEffect } from "react";
import { format, startOfMonth, endOfMonth, eachWeekOfInterval, parseISO } from "date-fns";
import {
  AlertDialog,
  AlertDialogTrigger,
  AlertDialogContent,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogFooter,
  AlertDialogDescription,
  AlertDialogAction,
  AlertDialogCancel,
} from "@/components/ui/alert-dialog";
import {
  Bell,
  ChevronDown,
  Plus,
  Link as LinkIcon,
  Eye,
  RefreshCw,
  ChevronsLeft,
  ChevronsRight,
  ChevronLeft,
  ChevronRight,
  Download,
} from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import AvailabilityFormat from "@/components/student/AvailabilityFormat";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { getProfile } from "@/lib/actions/user/client.actions";
import {
  getAllProfiles,
  getEventsWithTutorMonth,
  getUserFromId,
  resendEmailConfirmation,
} from "@/lib/actions/admin.actions";
import {
  editProfile,
  deactivateProfile,
  reactivateProfile,
} from "@/lib/actions/profile/server.actions";
import { getEvents } from "@/lib/actions/event/server.actions";
import { addUser, addedUserMessage } from "@/lib/actions/auth/client.actions";
import { getTutorSessions } from "@/lib/actions/tutor/actions";
import { createClient } from "@/lib/supabase/client";
import { Profile, Session, Event } from "@/types";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { LoadMoreButton } from "@/components/ui/load-more-button";
import { useLoadMore } from "@/hooks/useLoadMore";
import { ResponsiveList, ResponsiveListColumn } from "@/components/ui/responsive-list";
import toast, { Toaster } from "react-hot-toast";
import { getErrorMessage } from "@/lib/utils/error";
import { Combobox } from "@/components/ui/combobox";

import AddTutorForm from "./components/AddTutorForm";
import ProfileStatusForm from "./components/ProfileStatusForm";
import DeleteTutorForm from "./components/DeleteTutorForm";
import { inactiveLast } from "@/lib/utils/inactive-last";
import EditTutorForm from "./components/EditTutorForm";
import ManageTutorSessions from "./components/ManageTutorSessionForm";
import { Turret_Road } from "next/font/google";
import { capitalizeFirstLetter } from "@/lib/utils";
import { UserAvailabilities } from "../ui/UserAvailabilities";

const TutorList = ({ initialTutors }: any) => {
  const supabase = createClient();
  const { roster, change } = useSubHotline();
  const [tutors, setTutors] = useState<Profile[]>(initialTutors ?? []);
  const [filteredTutors, setFilteredTutors] = useState<Profile[]>(initialTutors ?? []);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [currentPage, setCurrentPage] = useState(1);
  const [rowsPerPage, setRowsPerPage] = useState(10);
  const [filterValue, setFilterValue] = useState("");
  const [hotlineOnly, setHotlineOnly] = useState(false);
  const hotlineFilter = hotlineOnly ? roster.data : undefined;
  const [orientationFilter, setOrientationFilter] = useState("all");
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [newTutor, setNewTutor] = useState<Partial<Profile>>({
    role: "Tutor",
    firstName: "",
    lastName: "",
    // dateOfBirth: "",
    startDate: "",
    availability: [],
    email: "",
    phoneNumber: "",
    parentName: "",
    parentPhone: "",
    parentEmail: "",
    timeZone: "",
    subjects_of_interest: [],
    status: "Active",
    tutorIds: [],
  });

  const [selectedTutor, setSelectedTutor] = useState<Profile | null>(null);

  //---Modals
  const [selectedTutorId, setSelectedTutorId] = useState<string | null>(null);
  const [isReactivateModalOpen, setIsReactivateModalOpen] = useState(false);
  const [isEditModalOpen, setIsEditModalOpen] = useState(false);

  const [sessionsData, setSessionsData] = useState<{
    [key: string]: Session[];
  }>({});
  const [eventsData, setEventsData] = useState<{ [key: string]: Event[] }>({});
  const [allTimeHours, setAllTimeHours] = useState<{ [key: string]: number }>({});
  const [addingTutor, setAddingTutor] = useState(false);

  const getTutorData = async () => {
    try {
      setLoading(true);
      setError(null);

      // getAllProfiles returns null for "no rows" as well as errors.
      const tutorsData = (await getAllProfiles("Tutor", "created_at", false)) ?? [];

      setTutors(tutorsData);
      setFilteredTutors(tutorsData);
    } catch (error) {
      console.error("Error fetching tutor data:", error);
      setError(error instanceof Error ? error.message : "An unknown error occurred");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const filtered = tutors.filter((tutor) => {
      if (hotlineFilter && !hotlineFilter.has(tutor.id)) return false;
      const searchTerm = filterValue.toLowerCase().trim();

      const tutorFirstName = tutor.firstName?.toLowerCase() || "";
      const tutorLastName = tutor.lastName?.toLowerCase() || "";
      const tutorEmail = tutor.email?.toLowerCase() || "";

      const fullName = `${tutorFirstName} ${tutorLastName}`.trim();

      const matchesSearch =
        !searchTerm ||
        tutorFirstName.includes(searchTerm) ||
        tutorLastName.includes(searchTerm) ||
        tutorEmail.includes(searchTerm) ||
        fullName.includes(searchTerm);

      const isOrientationComplete = Boolean(tutor.orientationCompletedAt);

      const matchesOrientation =
        orientationFilter === "all" ||
        (orientationFilter === "completed" && isOrientationComplete) ||
        (orientationFilter === "not_completed" && !isOrientationComplete);

      return matchesSearch && matchesOrientation;
    });
    // Inactive tutors go to the bottom (#807), before pagination so it holds across pages.
    setFilteredTutors(inactiveLast(filtered));
    setCurrentPage(1);
  }, [filterValue, orientationFilter, hotlineFilter, tutors]);

  const totalPages = Math.ceil(filteredTutors.length / rowsPerPage);

  const handlePageChange = (newPage: number) => {
    setCurrentPage(newPage);
  };

  const handleRowsPerPageChange = (value: string) => {
    setRowsPerPage(parseInt(value));
    setCurrentPage(1);
  };

  const handleTimeZone = (value: string) => {
    setNewTutor((prev) => ({ ...prev, timeZone: value }));
  };

  const handleTimeZoneForEdit = (value: string) => {
    setSelectedTutor((prev) => (prev ? ({ ...prev, timeZone: value } as Profile) : null));
  };

  const paginatedTutors = filteredTutors.slice(
    (currentPage - 1) * rowsPerPage,
    currentPage * rowsPerPage,
  );

  const {
    visibleItems: visibleTutors,
    hasMore: hasMoreTutors,
    loadMore: loadMoreTutors,
  } = useLoadMore(filteredTutors);

  const handleInputChange = (
    e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>,
  ) => {
    const { name, value } = e.target;
    setNewTutor((prev) => ({ ...prev, [name]: value }));
  };

  const handleInputChangeForEdit = (
    e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>,
  ) => {
    const { name, value } = e.target;
    setSelectedTutor((prev) => (prev ? ({ ...prev, [name]: value } as Profile) : null));
  };

  const handleComplexFieldsForEdit = (name: string, value: any) => {
    setSelectedTutor((prev) => (prev ? ({ ...prev, [name]: value } as Profile) : null));
  };

  const handleAvailabilityChange = (e: React.ChangeEvent<HTMLInputElement>, index: number) => {
    const { name, value } = e.target;
    setNewTutor((prev) => {
      const newAvailability = [...(prev.availability || [])];
      newAvailability[index] = { ...newAvailability[index], [name]: value };
      return { ...prev, availability: newAvailability };
    });
  };

  const handleSubjectsChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const subjects = e.target.value.split(",").map((subject) => subject.trim());
    setNewTutor((prev) => ({ ...prev, subjectsOfInterest: subjects }));
  };

  const handleAddTutorWithParam = async (tutor: Partial<Profile>) => {
    try {
      setAddingTutor(true);
      const result = await addUser(tutor, "Tutor", true);
      if (!result.ok) {
        toast.error(getErrorMessage(result.error, "Failed to add tutor. Please try again."), {
          duration: 10000,
        });
        return;
      }
      const addedTutor = result.profile;

      if (addedTutor) {
        setIsModalOpen(false);
        setTutors((prevTutors) => [...prevTutors, addedTutor]);
        setFilteredTutors((prev) => [...prev, addedTutor]);
        toast.success(addedUserMessage(result, "Tutor"), { duration: 8000 });
        if (result.warning) toast.error(result.warning, { duration: 10000 });

        setNewTutor({
          role: "Tutor",
          firstName: "",
          lastName: "",
          // dateOfBirth: "",
          startDate: "",
          availability: [],
          email: "",
          phoneNumber: "",
          parentName: "",
          parentPhone: "",
          parentEmail: "",
          timeZone: "",
          subjects_of_interest: [],
          status: "Active",
          tutorIds: [],
        });
      }
    } catch (error) {
      const err = error as Error;
      console.error("Error adding tutor:", err.message);

      // Provide more descriptive error messages
      if (err.message.includes("Email")) {
        toast.error(
          "Failed to add tutor. Please check the email address and ensure it is valid and unique.",
        );
      } else if (err.message.includes("required")) {
        toast.error("Failed to add tutor. Please fill in all required fields.");
      } else {
        toast.error(getErrorMessage(err, "Failed to add tutor. Please try again."));
      }
    } finally {
      setAddingTutor(false);
    }
  };

  const handleResendEmailConfirmation = async () => {
    if (selectedTutor) {
      try {
        await resendEmailConfirmation(selectedTutor.email);
        toast.success("Resent Email Confirmation");
      } catch (error) {
        console.error("Failed to resend email confirmation", error);
        toast.error("Failed to resend email confirmation");
      }
    }
  };

  // #807: deactivation is the standard way to remove a tutor. Deleting would cascade
  // away enrollments, pairings and hour credits, so Delete Tutor is reserved for
  // untouched onboarding accounts and guarded in the database (see DeleteTutorForm).
  const handleDeactivateTutor = async (profileId: string) => {
    try {
      await deactivateProfile(profileId);
      toast.success("Tutor deactivated");
      getTutorData();
    } catch (error) {
      toast.error("Failed to deactivate tutor");
      throw error;
    }
  };

  const handleReactivateTutor = async (profileId: string) => {
    try {
      await reactivateProfile(profileId);
      toast.success("Tutor reactivated");
      getTutorData();
    } catch (error) {
      toast.error("Failed to reactivate tutor");
      throw error;
    }
  };

  const handleGetSelectedTutor = async (profileId: string | null) => {
    if (profileId) {
      try {
        const data = await getUserFromId(profileId);
        setSelectedTutor(data as unknown as Profile);
        // setIsReactivateModalOpen(false);
        return data;
      } catch (error) {
        console.error("Failed to identify tutor");
      }
    }
  };

  const handleEditTutor = async () => {
    if (selectedTutor) {
      try {
        await editProfile(selectedTutor);
        toast.success("Tutor Edited Successfully");
        setIsEditModalOpen(false);
        setSelectedTutor(null);
        getTutorData();
      } catch (error) {
        toast.error("Failed to edit tutor");
      }
    }
  };

  const handleExportCSV = () => {
    const headers = ["First Name", "Last Name", "Email"];
    const csvData = filteredTutors.map((tutor) => [tutor.firstName, tutor.lastName, tutor.email]);

    const csvContent = [
      headers.join(","),
      ...csvData.map((row) => row.map((cell) => `"${(cell || "").replace(/"/g, '""')}"`).join(",")),
    ].join("\n");

    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.setAttribute("href", url);
    link.setAttribute("download", "tutors_export.csv");
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const renderResendEmailAction = (tutor: Profile) => (
    <AlertDialog>
      <AlertDialogTrigger asChild>
        <Button variant="ghost" size="icon">
          <RefreshCw className="h-4 w-4" />
        </Button>
      </AlertDialogTrigger>

      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle> Resend Confirmation Email for {tutor.firstName}</AlertDialogTitle>
          <AlertDialogDescription>
            Note: Will not resend confirmation email if the user has already signed in before
          </AlertDialogDescription>
        </AlertDialogHeader>{" "}
        <AlertDialogFooter>
          {" "}
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction
            onClick={() => {
              resendEmailConfirmation(tutor.email)
                .then(() => {
                  toast.success("Resent Email Confirmation");
                })
                .catch(() => {
                  toast.error("Failed to resend email confirmation");
                });
            }}
          >
            Resend
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );

  const columns: ResponsiveListColumn<Profile>[] = [
    {
      key: "status",
      header: "Status",
      cell: (tutor) => tutor.status,
      mobileCell: null,
    },
    {
      key: "orientation",
      header: "Orientation",
      cell: (tutor) => {
        const completed = Boolean(tutor.orientationCompletedAt);

        return completed ? (
          <span className="text-green-700 font-medium">Completed</span>
        ) : (
          <span className="text-red-700 font-medium">Not Completed</span>
        );
      },
    },
    {
      key: "startDate",
      header: "Start Date",
      cell: (tutor) => tutor.startDate,
      mobileLabel: "Start Date",
      mobileClassName: "text-sm text-muted-foreground",
    },
    {
      key: "name",
      header: "Tutor Name",
      cell: (tutor) => `${tutor.firstName} ${tutor.lastName}`,
      mobileCell: null,
    },
    {
      key: "hotline",
      header: "Sub Hotline",
      mobileLabel: "Sub Hotline",
      cell: (tutor) => {
        if (roster.isError)
          return (
            <Button variant="link" onClick={() => roster.refetch()}>
              Retry
            </Button>
          );
        if (!roster.data) return "Loading…";
        const joined = roster.data.get(tutor.id);
        return (
          <div className="flex items-center gap-2">
            {joined && <span>Since {format(parseISO(joined), "MMM d, yyyy")}</span>}
            <Button
              size="sm"
              variant="outline"
              disabled={change.isLoading}
              aria-label={`${joined ? "Remove" : "Add"} ${tutor.firstName} ${tutor.lastName} ${joined ? "from" : "to"} Sub Hotline`}
              onClick={() => change.mutate({ id: tutor.id, join: !joined })}
            >
              {joined ? "Remove" : "Add"}
            </Button>
          </div>
        );
      },
    },
    {
      key: "availability",
      header: "Availability",
      cell: (tutor) => <UserAvailabilities user={tutor} />,
    },
    {
      key: "subjects",
      header: "Subjects Teaching ",
      cell: (tutor) => (
        <>
          {tutor.subjects_of_interest?.map((item, i) => (
            <span key={i}>{item}</span>
          ))}
        </>
      ),
      cellClassName: "flex flex-col",
      mobileCell: (tutor) =>
        tutor.subjects_of_interest?.length > 0 && (
          <>
            <div className="font-medium">Subjects Teaching:</div>
            <div className="flex flex-wrap gap-2 mt-1">
              {tutor.subjects_of_interest.map((subject, i) => (
                <span key={i} className="px-2 py-1 text-xs bg-muted rounded-md">
                  {subject}
                </span>
              ))}
            </div>
          </>
        ),
    },
    {
      key: "email",
      header: "Email",
      cell: (tutor) => tutor.email,
      mobileLabel: "Email",
      mobileGroup: "contact",
    },
    {
      key: "phoneNumber",
      header: "Phone Number",
      cell: (tutor) => tutor.phoneNumber,
      mobileLabel: "Phone Number",
      mobileGroup: "contact",
    },
    {
      key: "gender",
      header: "Gender",
      cell: (tutor) => capitalizeFirstLetter(tutor.gender),
      mobileLabel: "Gender",
      mobileGroup: "contact",
    },
    {
      key: "actions",
      header: "Actions",
      cell: (tutor) => renderResendEmailAction(tutor),
      mobileCell: null,
    },
  ];

  return (
    <>
      {" "}
      <div className="flex flex-wrap justify-between items-center gap-2 mb-4">
        <div className="flex flex-wrap items-center gap-2">
          <Input
            type="text"
            placeholder="Filter tutors..."
            className="w-64"
            value={filterValue}
            onChange={(e) => setFilterValue(e.target.value)}
          />
          <Select
            value={orientationFilter}
            onValueChange={(value) => {
              console.log("Orientation Filter changed to:", value);
              setOrientationFilter(value);
            }}
          >
            <SelectTrigger className="w-[180px]">
              <SelectValue placeholder="Orientation Filter" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All</SelectItem>
              <SelectItem value="completed">Orientation Completed</SelectItem>
              <SelectItem value="not_completed">Orientation Not Completed</SelectItem>
            </SelectContent>
          </Select>
          <Button
            variant={hotlineOnly ? "default" : "outline"}
            aria-pressed={hotlineOnly}
            disabled={!roster.data}
            onClick={() => setHotlineOnly((current) => !current)}
          >
            Sub Hotline only
          </Button>
          <Button variant="outline" onClick={handleExportCSV}>
            <Download className="mr-2 h-4 w-4" /> Export CSV
          </Button>
          {/*Add Tutor*/}
          <AddTutorForm
            newTutor={newTutor}
            setNewTutor={setNewTutor}
            addingTutor={addingTutor}
            handleInputChange={handleInputChange}
            handleAddTutor={handleAddTutorWithParam}
            handleTimeZone={handleTimeZone}
          />
          <ProfileStatusForm
            profiles={tutors}
            roleLabel="Tutor"
            mode="deactivate"
            onConfirm={handleDeactivateTutor}
          />
          <ProfileStatusForm
            profiles={tutors}
            roleLabel="Tutor"
            mode="reactivate"
            onConfirm={handleReactivateTutor}
          />

          <DeleteTutorForm
            tutors={tutors}
            onDeleted={(profileId, email) => {
              setTutors((previous) => previous.filter((tutor) => tutor.id !== profileId));
              setSelectedTutor(null);
              setSelectedTutorId(null);
              setNewTutor((previous) => ({ ...previous, email }));
              toast.success(`Tutor removed. Use Add Tutor to recreate and reinvite ${email}.`, {
                duration: 8000,
              });
            }}
          />

          {/*Reactivate Student*/}
          <EditTutorForm
            isReactivateModalOpen={isReactivateModalOpen}
            setIsReactivateModalOpen={setIsReactivateModalOpen}
            isEditModalOpen={isEditModalOpen}
            setIsEditModalOpen={setIsEditModalOpen}
            tutors={tutors}
            selectedTutor={selectedTutor}
            selectedTutorId={selectedTutorId}
            setSelectedTutor={setSelectedTutor}
            setSelectedTutorId={setSelectedTutorId}
            handleEditTutor={handleEditTutor}
            handleGetSelectedTutor={handleGetSelectedTutor}
            handleInputChangeForEdit={handleInputChangeForEdit}
            handleComplexFieldsForEdit={handleComplexFieldsForEdit}
            handleTimeZoneForEdit={handleTimeZoneForEdit}
          />
          <ManageTutorSessions tutors={tutors} />
          {/*Edit Page*/}
        </div>
      </div>
      <ResponsiveList
        desktopWrapperClassName="overflow-x-auto"
        columns={columns}
        rows={paginatedTutors}
        mobileRows={visibleTutors}
        rowKey={(tutor, index) => index}
        mobileTitle={(tutor) => `${tutor.firstName} ${tutor.lastName}`}
        mobileSubtitle={(tutor) => tutor.status}
        mobileAction={(tutor) => renderResendEmailAction(tutor)}
        mobileFooter={<LoadMoreButton hasMore={hasMoreTutors} onClick={loadMoreTutors} />}
      />
      <div className="mt-4 hidden md:flex justify-between items-center">
        <span>{filteredTutors.length} row(s) total.</span>
        <div className="flex items-center space-x-2">
          <span>Rows per page</span>
          <Select value={rowsPerPage.toString()} onValueChange={handleRowsPerPageChange}>
            <SelectTrigger className="w-[70px]">
              <SelectValue placeholder={rowsPerPage.toString()} />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="10">10</SelectItem>
              <SelectItem value="20">20</SelectItem>
              <SelectItem value="50">50</SelectItem>
            </SelectContent>
          </Select>
          <span>
            Page {currentPage} of {totalPages}
          </span>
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
      <Toaster />
    </>
  );
};

export default TutorList;
