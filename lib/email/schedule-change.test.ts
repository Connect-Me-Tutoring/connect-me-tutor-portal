import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Session } from "@/types";

const sendMail = vi.hoisted(() => vi.fn());
const row = vi.hoisted(() => ({
  current: {} as Record<string, unknown>,
  upcoming: [] as Array<{ date: string }>,
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/email/mailer", () => ({ sendMail }));
vi.mock("@/lib/posthog", () => ({ logError: vi.fn().mockResolvedValue(undefined) }));
vi.mock("@/lib/utils", () => ({ withRetry: (fn: () => unknown) => fn() }));
vi.mock("@/lib/supabase/server", () => {
  const from = (table: string) => {
    const query: Record<string, unknown> = {
      throwOnError: async () => ({ data: table === "Sessions" ? row.upcoming : row.current }),
    };
    for (const method of ["select", "eq", "gt", "order", "limit", "single"]) {
      query[method] = () => query;
    }
    return query;
  };
  return { createAdminClient: async () => ({ from }) };
});

const { emailFamilySessionMoved, emailFamilyScheduleChanged } = await import("./schedule-change");

const session = (student: Record<string, unknown>) =>
  ({
    id: "s1",
    date: "2027-01-07T20:00:00.000Z",
    student: { firstName: "Sam", lastName: "Lee", ...student },
    tutor: { firstName: "Tia", lastName: "Ng" },
    meeting: { link: "https://zoom.us/j/1" },
  }) as unknown as Session;
const PREVIOUS = "2027-01-03T15:00:00.000Z";

beforeEach(() => {
  vi.clearAllMocks();
  sendMail.mockResolvedValue({ data: { id: "1" }, error: null });
});

describe("emailFamilySessionMoved", () => {
  it("emails the student and parent the old and new times in Eastern time", async () => {
    await expect(
      emailFamilySessionMoved(
        session({ email: "sam@example.com", parentEmail: "parent@example.com" }),
        PREVIOUS,
      ),
    ).resolves.toBe(true);

    const mail = sendMail.mock.calls[0][0];
    expect(mail.to).toEqual(["sam@example.com", "parent@example.com"]);
    expect(mail.html).toContain("Sunday, January 3, 2027, 10:00 AM EST");
    expect(mail.html).toContain("Thursday, January 7, 2027");
    expect(mail.html).toContain("3:00 PM EST");
  });

  it("sends once to a shared address and skips a malformed one", async () => {
    await emailFamilySessionMoved(
      session({ email: "sam@example.com", parentEmail: " Sam@Example.com " }),
      PREVIOUS,
    );
    await emailFamilySessionMoved(
      session({ email: "sam@example.com", parentEmail: "n/a" }),
      PREVIOUS,
    );
    expect(sendMail.mock.calls.map(([mail]) => mail.to)).toEqual([
      ["sam@example.com"],
      ["sam@example.com"],
    ]);
  });

  it("returns false instead of throwing when nothing can be sent", async () => {
    await expect(emailFamilySessionMoved(session({ email: "" }), PREVIOUS)).resolves.toBe(false);
    expect(sendMail).not.toHaveBeenCalled();

    sendMail.mockResolvedValue({ data: null, error: new Error("down") });
    await expect(
      emailFamilySessionMoved(session({ email: "sam@example.com" }), PREVIOUS),
    ).resolves.toBe(false);
  });
});

describe("emailFamilyScheduleChanged", () => {
  it("emails the old and new regular times", async () => {
    row.current = {
      day: "Thursday",
      start_time: "15:00:00",
      end_time: "16:00:00",
      frequency: "weekly",
      student: { first_name: "Sam", last_name: "Lee", email: "sam@example.com", parent_email: "" },
      tutor: { first_name: "Tia", last_name: "Ng" },
      meeting: null,
    };
    row.upcoming = [{ date: "2027-01-07T20:00:00.000Z" }];
    await expect(
      emailFamilyScheduleChanged("e1", "Every Sunday, 10:00 AM - 11:00 AM ET"),
    ).resolves.toBe(true);

    const mail = sendMail.mock.calls[0][0];
    expect(mail.to).toEqual(["sam@example.com"]);
    expect(mail.html).toContain("Every Sunday, 10:00 AM - 11:00 AM ET");
    expect(mail.html).toContain("Every Thursday, 3:00 PM - 4:00 PM ET");
    expect(mail.html).toContain("Thursday, January 7, 2027, 3:00 PM EST");
  });
});
