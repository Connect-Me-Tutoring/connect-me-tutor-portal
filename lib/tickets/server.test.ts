import { beforeEach, describe, expect, it, vi } from "vitest";
import type { User } from "@supabase/supabase-js";
import type { Profile, Session } from "@/types";
import { openSessionConcernTicket } from "@/lib/tickets/server";

const { insert, update, single, maybeSingle, neq, sendMail } = vi.hoisted(() => ({
  insert: vi.fn(),
  update: vi.fn(),
  single: vi.fn(),
  maybeSingle: vi.fn(),
  neq: vi.fn(),
  sendMail: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/server", () => ({
  createAdminClient: async () => ({ from: () => ({ insert, update }) }),
}));
vi.mock("@/lib/email/mailer", () => ({ sendMail }));
vi.mock("@/lib/posthog", () => ({ logError: vi.fn(), logEvent: vi.fn() }));

const session = {
  id: "session-1",
  tutor: { firstName: "Tina", lastName: "Tutor" },
  student: { firstName: "Sam", lastName: "Student" },
} as Session;
const submitter = {
  user: { id: "user-1" } as User,
  profile: {
    id: "profile-1",
    firstName: "Tina",
    lastName: "Tutor",
    role: "Tutor",
    email: "tina@example.com",
  } as Profile,
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("TECH_EMAIL", "tech@example.com");
  const chain = { select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(), neq };
  neq.mockReturnValue({ select: () => ({ maybeSingle }) });
  insert.mockReturnValue({ select: () => ({ single }) });
  update.mockReturnValue(chain);
  single.mockResolvedValue({ data: { id: "ticket-1" }, error: null });
  sendMail.mockResolvedValue({ error: null });
});

describe("openSessionConcernTicket", () => {
  it("saves a technical ticket linked to the session and emails the tech team", async () => {
    await openSessionConcernTicket(session, "Zoom link is broken", submitter);
    expect(insert).toHaveBeenCalledWith(
      expect.objectContaining({
        session_id: "session-1",
        user_id: "user-1",
        category: "technical",
        subject: "Session Exit Form concern: Tina Tutor / Sam Student",
        description: "Zoom link is broken",
      }),
    );
    expect(sendMail).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ to: "tina@example.com", cc: ["tech@example.com"] }),
    );
  });

  it("does nothing when the same concern already has its ticket", async () => {
    single.mockResolvedValue({ data: null, error: { code: "23505" } });
    maybeSingle.mockResolvedValue({ data: null, error: null });
    await openSessionConcernTicket(session, "Zoom link is broken", submitter);
    expect(sendMail).not.toHaveBeenCalled();
  });

  it("updates and reopens the ticket when the concern was reworded", async () => {
    single.mockResolvedValue({ data: null, error: { code: "23505" } });
    maybeSingle.mockResolvedValue({ data: { id: "ticket-1" }, error: null });
    await openSessionConcernTicket(session, "Whiteboard is broken", submitter);
    expect(update).toHaveBeenCalledWith({ description: "Whiteboard is broken", status: "open" });
    expect(sendMail).toHaveBeenCalledOnce();
  });

  it("throws when the ticket can't be saved", async () => {
    single.mockResolvedValue({ data: null, error: { code: "500" } });
    await expect(openSessionConcernTicket(session, "Broken", submitter)).rejects.toMatchObject({
      code: "500",
    });
    expect(sendMail).not.toHaveBeenCalled();
  });
});
