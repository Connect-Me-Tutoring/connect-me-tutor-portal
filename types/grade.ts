// Grade values stored on student profiles. The yearly promotion (the
// promote_student_grades database function) moves each one up a step, and
// 12th grade becomes "Graduated".
export const STUDENT_GRADES = [
  "Kindergarten",
  "1st-grade",
  "2nd-grade",
  "3rd-grade",
  "4th-grade",
  "5th-grade",
  "6th-grade",
  "7th-grade",
  "8th-grade",
  "9th-grade",
  "10th-grade",
  "11th-grade",
  "12th-grade",
  "Graduated",
] as const;

export type StudentGrade = (typeof STUDENT_GRADES)[number];
