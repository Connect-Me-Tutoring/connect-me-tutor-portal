"use server";

import { addWeeks, format, startOfWeek, subWeeks } from "date-fns";
import { toZonedTime } from "date-fns-tz";
import { requireAdmin } from "@/lib/actions/auth/authz.server";
import { createAdminClient } from "@/lib/supabase/server";
import { Table } from "@/lib/supabase/tables";

const TIMEZONE = "America/New_York";
const DELETION_SUBJECT = "Inactivating Connect Me Enrollment";
const DELETION_BODY_MARKER = "%has deactivated to free up%";
const PAGE_SIZE = 1000;

export interface WeeklyDeletionPoint {
  weekStart: string;
  count: number;
}

export interface InactiveDeletionStats {
  weeks: WeeklyDeletionPoint[];
  thisWeekCount: number;
  lastWeekCount: number;
  totalCount: number;
}

function getMondayKey(date: Date): string {
  const zoned = toZonedTime(date, TIMEZONE);
  const monday = startOfWeek(zoned, { weekStartsOn: 1 });
  return format(monday, "yyyy-MM-dd");
}

export async function getWeeklyInactiveDeletions(): Promise<{
  data: InactiveDeletionStats | null;
  error: string | null;
}> {
  await requireAdmin();

  try {
    const supabase = await createAdminClient();
    const countsByWeek = new Map<string, number>();

    let from = 0;
    while (true) {
      const { data, error } = await supabase
        .from(Table.Emails)
        .select("created_at")
        .eq("subject", DELETION_SUBJECT)
        .ilike("content", DELETION_BODY_MARKER)
        .order("created_at", { ascending: true })
        .range(from, from + PAGE_SIZE - 1);

      if (error) {
        return { data: null, error: error.message };
      }

      if (!data || data.length === 0) break;

      for (const row of data) {
        if (!row.created_at) continue;
        const weekKey = getMondayKey(new Date(row.created_at));
        countsByWeek.set(weekKey, (countsByWeek.get(weekKey) ?? 0) + 1);
      }

      if (data.length < PAGE_SIZE) break;
      from += PAGE_SIZE;
    }

    const nowZoned = toZonedTime(new Date(), TIMEZONE);
    const currentMonday = startOfWeek(nowZoned, { weekStartsOn: 1 });
    const currentWeekKey = format(currentMonday, "yyyy-MM-dd");
    const lastWeekKey = format(subWeeks(currentMonday, 1), "yyyy-MM-dd");

    const sortedKeys = Array.from(countsByWeek.keys()).sort();
    const firstMonday =
      sortedKeys.length > 0
        ? startOfWeek(new Date(`${sortedKeys[0]}T00:00:00`), { weekStartsOn: 1 })
        : subWeeks(currentMonday, 11);

    const weeks: WeeklyDeletionPoint[] = [];
    let cursor = firstMonday;
    let totalCount = 0;

    while (cursor <= currentMonday) {
      const weekStart = format(cursor, "yyyy-MM-dd");
      const count = countsByWeek.get(weekStart) ?? 0;
      weeks.push({ weekStart, count });
      totalCount += count;
      cursor = addWeeks(cursor, 1);
    }

    return {
      data: {
        weeks,
        thisWeekCount: countsByWeek.get(currentWeekKey) ?? 0,
        lastWeekCount: countsByWeek.get(lastWeekKey) ?? 0,
        totalCount,
      },
      error: null,
    };
  } catch (err) {
    return {
      data: null,
      error: err instanceof Error ? err.message : "Failed to load inactive pairing deletions",
    };
  }
}
