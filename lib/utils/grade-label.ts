/**
 * Turns a stored grade value ("4th-grade", "Kindergarten", "Graduated") into the label
 * shown to admins ("4th Grade"). Unknown values are shown as stored.
 */
export function formatGradeLabel(grade?: string | null): string {
  if (!grade || !grade.trim()) return "Not set";

  const value = grade.trim();
  if (value === "Kindergarten" || value === "Graduated") return value;

  const match = /^(\d)(st|nd|rd|th)-grade$/.exec(value);
  if (!match) return value;

  return `${match[1]}${match[2]} Grade`;
}
