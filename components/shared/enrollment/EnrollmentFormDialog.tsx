"use client";
import { useEffect, useRef, useState } from "react";
import { ChevronDown, Check, Circle, Loader2 } from "lucide-react";
import toast from "react-hot-toast";
import {
  previewEnrollmentScheduleChange,
  type EnrollmentScheduleChange,
} from "@/lib/actions/enrollment/server.actions";
import { cn } from "@/lib/utils";
import ScheduleChangeConfirmation from "./ScheduleChangeConfirmation";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { ScrollArea } from "@/components/ui/scrollarea";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import AvailabilityForm from "@/components/ui/availability-form";
import type { Availability, Enrollment, Meeting, Profile } from "@/types";

export type EnrollmentDraft = Omit<Enrollment, "id" | "createdAt">;

interface EnrollmentFormDialogProps {
  mode: "add" | "edit";
  context: "admin" | "tutor";
  enrollment: EnrollmentDraft | Enrollment | null;
  onInputChange: (e: { target: { name: string; value: string } }) => void;
  onFrequencyChange: (value: string) => void;
  availabilityList: Availability[];
  onAvailabilityChange: (availability: Availability[]) => void;

  students: Profile[];
  selectedStudentId: string;
  onStudentSelect: (student: Profile) => void;

  // Tutor combobox is only rendered for context === "admin"; tutor context shows
  // a read-only label instead since a tutor's own `tutors` list is always just
  // themselves and could never functionally pick anyone else.
  tutors: Profile[];
  selectedTutorId: string;
  onTutorSelect: (tutor: Profile) => void;

  meetings: Meeting[];
  meetingAvailability: Record<string, boolean>;
  isCheckingMeetingAvailability: boolean;
  onMeetingDropdownOpen: () => void;

  onSubmit: () => Promise<void> | void;
}

/**
 * The form is its own component so that its state, including an unanswered confirmation, goes
 * away when the dialog closes instead of carrying over to the next enrollment.
 */
const EnrollmentFormDialog: React.FC<EnrollmentFormDialogProps> = (props) => (
  <DialogContent className="sm:max-w-[500px]">
    <EnrollmentForm {...props} />
  </DialogContent>
);

const EnrollmentForm: React.FC<EnrollmentFormDialogProps> = ({
  mode,
  context,
  enrollment,
  onInputChange,
  onFrequencyChange,
  availabilityList,
  onAvailabilityChange,
  students,
  selectedStudentId,
  onStudentSelect,
  tutors,
  selectedTutorId,
  onTutorSelect,
  meetings,
  meetingAvailability,
  isCheckingMeetingAvailability,
  onMeetingDropdownOpen,
  onSubmit,
}) => {
  const [openStudentOptions, setOpenStudentOptions] = useState(false);
  const [openTutorOptions, setOpenTutorOptions] = useState(false);
  const [studentSearch, setStudentSearch] = useState("");
  const [tutorSearch, setTutorSearch] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);

  const [scheduleChange, setScheduleChange] = useState<EnrollmentScheduleChange | null>(null);

  const isOpen = useRef(true);
  useEffect(() => {
    isOpen.current = true;
    return () => {
      isOpen.current = false;
    };
  }, []);

  const save = async () => {
    setScheduleChange(null);
    setIsSubmitting(true);
    try {
      await onSubmit();
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSubmit = async () => {
    if (isSubmitting) return;
    if (mode === "edit" && enrollment && "id" in enrollment) {
      setIsSubmitting(true);
      try {
        const change = await previewEnrollmentScheduleChange(enrollment);
        // Closing the dialog while this was loading abandons the edit.
        if (!isOpen.current) return;
        if (change) {
          setScheduleChange(change);
          return;
        }
      } catch (error) {
        console.error("Error checking the schedule change:", error);
        toast.error("Couldn't check this change, so nothing was saved. Please try again.");
        return;
      } finally {
        setIsSubmitting(false);
      }
    }
    await save();
  };

  const title = mode === "add" ? "Add New Enrollment" : "Edit Enrollment";
  const submitLabel = mode === "add" ? "Add Enrollment" : "Update Enrollment";
  const selectedStudent = students.find((student) => student.id === selectedStudentId);
  const selectedTutor = tutors.find((tutor) => tutor.id === selectedTutorId);

  return (
    <>
      <DialogHeader>
        <DialogTitle>{title}</DialogTitle>
        <DialogDescription className="sr-only">
          {mode === "add" ? "add a new enrollment" : "edit enrollment details"}
        </DialogDescription>
      </DialogHeader>
      <ScrollArea className="max-h-[calc(80vh-120px)] pr-4">
        {enrollment && (
          // Locked while saving, so what gets confirmed is what gets saved. The fieldset doesn't
          // stop a Select from opening, so each one that edits the enrollment is disabled too.
          <fieldset disabled={isSubmitting} className="grid gap-4 py-4">
            <div className="grid grid-cols-4 items-center gap-4">
              <Label className="text-right">Student</Label>
              <Popover open={openStudentOptions} onOpenChange={setOpenStudentOptions}>
                <PopoverTrigger asChild>
                  <Button
                    variant="outline"
                    role="combobox"
                    aria-expanded={openStudentOptions}
                    className="col-span-3"
                  >
                    {selectedStudent
                      ? `${selectedStudent.firstName} ${selectedStudent.lastName}`
                      : "Select a student"}
                    <ChevronDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
                  </Button>
                </PopoverTrigger>
                <PopoverContent>
                  <Command>
                    <CommandInput
                      placeholder="Search student..."
                      value={studentSearch}
                      onValueChange={setStudentSearch}
                    />
                    <CommandList>
                      <CommandEmpty>No student found.</CommandEmpty>
                      <CommandGroup>
                        {students.map((student) => (
                          <CommandItem
                            key={student.id}
                            value={student.id}
                            keywords={[student.firstName, student.lastName, student.email].filter(
                              Boolean,
                            )}
                            onSelect={() => {
                              onStudentSelect(student);
                              setOpenStudentOptions(false);
                            }}
                          >
                            <Check
                              className={cn(
                                "mr-2 h-4 w-4",
                                selectedStudentId === student.id ? "opacity-100" : "opacity-0",
                              )}
                            />
                            {student.firstName} {student.lastName} - {student.email}
                          </CommandItem>
                        ))}
                      </CommandGroup>
                    </CommandList>
                  </Command>
                </PopoverContent>
              </Popover>
            </div>

            <div className="grid grid-cols-4 items-center gap-4">
              {context === "admin" ? (
                <>
                  {" "}
                  <Label className="text-right">Tutor</Label>
                  <Popover open={openTutorOptions} onOpenChange={setOpenTutorOptions}>
                    <PopoverTrigger asChild>
                      <Button
                        variant="outline"
                        role="combobox"
                        aria-expanded={openTutorOptions}
                        className="col-span-3"
                      >
                        {selectedTutor
                          ? `${selectedTutor.firstName} ${selectedTutor.lastName}`
                          : "Select a tutor"}
                        <ChevronDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
                      </Button>
                    </PopoverTrigger>
                    <PopoverContent>
                      <Command>
                        <CommandInput
                          placeholder="Search Tutor..."
                          value={tutorSearch}
                          onValueChange={setTutorSearch}
                        />
                        <CommandList>
                          <CommandEmpty>No Tutor found.</CommandEmpty>
                          <CommandGroup>
                            {tutors.map((tutor) => (
                              <CommandItem
                                key={tutor.id}
                                value={tutor.id}
                                keywords={[tutor.firstName, tutor.lastName, tutor.email].filter(
                                  Boolean,
                                )}
                                onSelect={() => {
                                  onTutorSelect(tutor);
                                  setOpenTutorOptions(false);
                                }}
                              >
                                <Check
                                  className={cn(
                                    "mr-2 h-4 w-4",
                                    selectedTutorId === tutor.id ? "opacity-100" : "opacity-0",
                                  )}
                                />
                                {tutor.firstName} {tutor.lastName} - {tutor.email}
                              </CommandItem>
                            ))}
                          </CommandGroup>
                        </CommandList>
                      </Command>
                    </PopoverContent>
                  </Popover>
                </>
              ) : (
                ""
              )}
            </div>

            <AvailabilityForm
              availabilityList={availabilityList}
              setAvailabilityList={onAvailabilityChange}
            />

            <div className="grid grid-cols-[80px_1fr] items-center gap-4">
              <Label className="text-right">Frequency</Label>
              <div className="flex items-center gap-2">
                <Select
                  value={enrollment.frequency}
                  disabled={isSubmitting}
                  onValueChange={onFrequencyChange}
                >
                  <SelectTrigger className="w-full">
                    <SelectValue placeholder="weekly" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="weekly">Weekly</SelectItem>
                    <SelectItem value="biweekly" disabled={mode === "edit"}>
                      Biweekly
                    </SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <Label className="text-right">Summary</Label>
              <Input name="summary" value={enrollment.summary} onChange={onInputChange} />

              <Label className="text-right">Start Date</Label>
              <Input
                name="startDate"
                type="date"
                value={enrollment.startDate}
                onChange={onInputChange}
              />
            </div>

            <div>
              <Label>Meeting Link</Label>
              <Select
                value={enrollment.meetingId}
                disabled={isSubmitting || isCheckingMeetingAvailability}
                onOpenChange={(open) => {
                  if (open) onMeetingDropdownOpen();
                }}
                onValueChange={(value) => onInputChange({ target: { name: "meetingId", value } })}
              >
                <SelectTrigger>
                  <SelectValue placeholder="Select a meeting link">
                    {isCheckingMeetingAvailability ? (
                      <>
                        Checking meeting availabilites
                        <Loader2 className="mx-2 h-4 w-4 animate-spin" />
                      </>
                    ) : enrollment.meetingId ? (
                      meetings.find((meeting) => meeting.id === enrollment.meetingId)?.name
                    ) : (
                      "Select a meeting"
                    )}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {meetings.map((meeting) => (
                    <SelectItem
                      key={meeting.id}
                      value={meeting.id}
                      className="flex items-center justify-between"
                      disabled={isCheckingMeetingAvailability || !meetingAvailability[meeting.id]}
                    >
                      <span>
                        {meeting.name} - {meeting.id}
                      </span>
                      <Circle
                        className={`w-2 h-2 ml-2 ${
                          meetingAvailability[meeting.id] ? "text-green-500" : "text-red-500"
                        } fill-current`}
                      />
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </fieldset>
        )}
      </ScrollArea>

      <Button onClick={handleSubmit} disabled={isSubmitting}>
        {isSubmitting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
        {isSubmitting ? "Saving..." : submitLabel}
      </Button>

      <ScheduleChangeConfirmation
        change={scheduleChange}
        context={context}
        onCancel={() => setScheduleChange(null)}
        onConfirm={save}
      />
    </>
  );
};

export default EnrollmentFormDialog;
