import { beforeEach, describe, expect, it, vi } from "vitest";

const tables = vi.hoisted(() => ({}) as Record<string, unknown[]>);
const or = vi.hoisted(() => vi.fn());
vi.mock("@/lib/posthog", () => ({ logError: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    from: (table: string) => {
      const query: Record<string, unknown> = {};
      for (const method of ["select", "eq", "gte", "order"]) query[method] = () => query;
      query.or = or.mockReturnValue(query);
      query.in = (_column: string, ids: string[]) => {
        tables[table] = tables[table].filter((row) => ids.includes((row as { id: string }).id));
        return query;
      };
      query.throwOnError = async () => ({ data: tables[table] });
      return query;
    },
  }),
}));

import { getMyTutors } from "./my-tutors.server";

const now = new Date("2026-12-30T22:30:00Z");

describe("getMyTutors", () => {
  beforeEach(() => {
    tables.Pairings = [{ id: "p1", tutor_id: "t1" }];
    tables.Enrollments = [
      { tutor_id: "t1", day: "Tuesday", start_time: "17:00:00", frequency: "weekly" },
      { tutor_id: "t2", day: "Friday", start_time: "09:30:00", frequency: "biweekly" },
    ];
    tables.Sessions = [
      { tutor_id: "t1", date: "2026-12-30T20:00:00Z", duration: 1, meeting_id: "over" },
      { tutor_id: "t1", date: "2026-12-30T22:00:00Z", duration: 1, meeting_id: "now" },
    ];
    tables.Profiles = [
      {
        id: "t1",
        first_name: "Maya",
        last_name: "Chen",
        subjects_of_interest: ["Math"],
        languages_spoken: null,
      },
      { id: "t2", first_name: "Omar", last_name: "Diaz" },
    ];
  });

  it("gives each tutor their weekly time, chat and the session in progress", async () => {
    const [maya, omar] = await getMyTutors("s1", now);
    expect(maya).toMatchObject({
      name: "Maya Chen",
      subjects: ["Math"],
      languages: [],
      pairingId: "p1",
      nextSession: { meetingId: "now" },
    });
    expect(maya.weeklyTimes).toEqual([expect.stringMatching(/^Tuesdays, 5:00 ?PM ET$/i)]);
    expect(omar).toMatchObject({ pairingId: null, nextSession: null });
    expect(omar.weeklyTimes[0]).toContain("Every other Friday");
  });

  it("includes a tutor known only from an upcoming session", async () => {
    tables.Pairings = [];
    tables.Enrollments = [];
    const tutors = await getMyTutors("s1", now);
    expect(tutors).toHaveLength(1);
    expect(tutors[0]).toMatchObject({
      name: "Maya Chen",
      weeklyTimes: [],
      pairingId: null,
      nextSession: { meetingId: "now" },
    });
  });

  it("leaves out enrollments past their end date", async () => {
    await getMyTutors("s1", now);
    expect(or).toHaveBeenCalledWith("end_date.is.null,end_date.gte.2026-12-30T22:30:00.000Z");
  });

  it("returns nothing for a student whose sessions are all over", async () => {
    tables.Pairings = [];
    tables.Enrollments = [];
    tables.Sessions = tables.Sessions.slice(0, 1);
    expect(await getMyTutors("s1", now)).toEqual([]);
  });
});
