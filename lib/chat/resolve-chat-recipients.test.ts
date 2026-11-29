import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/posthog", () => ({ logError: vi.fn() }));

import { StudentAnnouncementsRoomId } from "@/constants/chat";
import { resolveChatRecipientProfiles } from "./resolve-chat-recipients";

const MAX_ROWS = 2000;

type Row = Record<string, unknown>;

/**
 * Minimal stand-in for the Supabase client: supports the eq / in / order / range calls the
 * resolver makes and, like the Data API, returns at most MAX_ROWS rows per request.
 */
function fakeAdmin(tables: Record<string, Row[]>) {
  const inSizes: number[] = [];

  const from = (table: string) => {
    let rows = [...(tables[table] ?? [])];
    let window: [number, number] | null = null;

    const builder: any = {
      select: () => builder,
      eq: (col: string, val: unknown) => {
        rows = rows.filter((r) => r[col] === val);
        return builder;
      },
      in: (col: string, vals: unknown[]) => {
        inSizes.push(vals.length);
        rows = rows.filter((r) => vals.includes(r[col]));
        return builder;
      },
      order: () => builder,
      range: (a: number, b: number) => {
        window = [a, b];
        return builder;
      },
      then: (resolve: (v: unknown) => void) => {
        const [a, b] = window ?? [0, Infinity];
        const end = Math.min(b + 1, a + MAX_ROWS);
        resolve({ data: rows.slice(a, end), error: null });
      },
    };
    return builder;
  };

  return { admin: { from } as any, inSizes };
}

describe("resolveChatRecipientProfiles announcements", () => {
  it("returns every student even when there are more than the Data API row cap", async () => {
    const students = Array.from({ length: 2007 }, (_, i) => ({
      id: `s${i}`,
      user_id: `u${i}`,
      role: "Student",
      // Some students only have their email on user_settings.
      email: i % 3 === 0 ? null : `s${i}@example.com`,
      first_name: "S",
      last_name: `${i}`,
    }));
    const userSettings = students.map((s) => ({ user_id: s.user_id, email: `u-${s.id}@example.com` }));
    const tutor = { id: "t0", user_id: "ut0", role: "Tutor", email: "t@example.com", first_name: "T", last_name: "0" };

    const { admin, inSizes } = fakeAdmin({
      Profiles: [...students, tutor],
      user_settings: userSettings,
    });

    const recipients = await resolveChatRecipientProfiles(
      admin,
      StudentAnnouncementsRoomId,
      "announcements",
    );

    expect(recipients).toHaveLength(2007);
    expect(recipients.some((r) => r.id === "t0")).toBe(false);
    expect(recipients.find((r) => r.id === "s2006")?.email).toBe("s2006@example.com");
    // Missing profile email falls back to user_settings.
    expect(recipients.find((r) => r.id === "s0")?.email).toBe("u-s0@example.com");
    expect(recipients.every((r) => r.email)).toBe(true);
    // No oversized `.in()` URL.
    expect(Math.max(...inSizes)).toBeLessThanOrEqual(200);
  });
});
