import { SessionExitFormCategory } from "@/types/sessionExitForm";

export const SESSION_SUBJECTS = [
  "Math",
  "Science",
  "English/ELA",
  "Social Studies",
  "World Languages",
  "Computer Science",
  "Other",
] as const;

export const CATEGORY_LABELS: Record<SessionExitFormCategory, string> = {
  attendance: "Attendance & Engagement",
  technical: "Technical and Portal Issues",
  behavior: "Student Behavior and Support",
  urgent: "Urgent Escalation",
};

/** Longest question/concern a support ticket or the support sheet accepts. */
export const MAX_CONCERN_LENGTH = 5000;

/** A spot check removed this session's hour; only operations can give it back. */
export const HOUR_REMOVED_UNDO_ERROR =
  "This session's volunteer hour was removed by a spot check, so its exit form can't be undone. Reply to the spot-check email if you think it's a mistake.";
