import { beforeEach, describe, expect, it, vi } from "vitest";
import { render } from "@react-email/components";
import type { User } from "@supabase/supabase-js";
import type { Profile, Session } from "@/types";
import { openSessionConcernTicket } from "@/lib/tickets/server";

const { insert, update, updateEq, single, readExisting, sendMail } = vi.hoisted(() => ({
  insert: vi.fn(),
  update: vi.fn(),
  updateEq: vi.fn(),
  single: vi.fn(),
  readExisting: vi.fn(),
  sendMail: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/server", () => ({
  createAdminClient: async () => ({
    from: () => ({
      insert,
      update,
      select: () => ({ eq: () => ({ single: readExisting }) }),
    }),
  }),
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
  vi.stubEnv("DEV_EMAIL", "dev@example.com");
  insert.mockReturnValue({ select: () => ({ single }) });
  update.mockReturnValue({ eq: updateEq });
  updateEq.mockResolvedValue({ error: null });
  readExisting.mockResolvedValue({
    data: { id: "ticket-1", description: "Zoom link is broken" },
    error: null,
  });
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
      expect.objectContaining({
        to: "tina@example.com",
        cc: ["tech@example.com", "dev@example.com"],
        subject: "[Ticket][MEDIUM] Session Exit Form concern", // no student name
      }),
    );
  });

  it.each([
    ["is unset", ""],
    ["matches the tech team's", "tech@example.com"],
  ])("cc's only the tech team when DEV_EMAIL %s", async (_case, devEmail) => {
    vi.stubEnv("DEV_EMAIL", devEmail);
    await openSessionConcernTicket(session, "Zoom link is broken", submitter);
    expect(sendMail).toHaveBeenCalledWith(expect.objectContaining({ cc: ["tech@example.com"] }));
  });

  it("emails the tech team with DEV_EMAIL cc'd when the submitter has no email", async () => {
    await openSessionConcernTicket(session, "Zoom link is broken", {
      ...submitter,
      profile: { ...submitter.profile, email: "" },
    });
    expect(sendMail).toHaveBeenCalledWith(
      expect.objectContaining({ to: "tech@example.com", cc: ["dev@example.com"] }),
    );
  });

  it("keeps names out of the inbox preview but in the email", async () => {
    await openSessionConcernTicket(session, "Zoom link is broken", submitter);
    const html = await render(sendMail.mock.calls[0][0].react);
    expect(html).toContain("Ticket received: Session Exit Form concern<");
    expect(html).not.toContain("Ticket received: Session Exit Form concern:");
    expect(html).toContain("Sam Student");
  });

  it("does nothing when the same concern already has its ticket", async () => {
    single.mockResolvedValue({ data: null, error: { code: "23505" } });
    await openSessionConcernTicket(session, "Zoom link is broken", submitter);
    expect(update).not.toHaveBeenCalled();
    expect(sendMail).not.toHaveBeenCalled();
  });

  it("updates and reopens the ticket when the concern was reworded", async () => {
    single.mockResolvedValue({ data: null, error: { code: "23505" } });
    await openSessionConcernTicket(session, "Whiteboard is broken", submitter);
    expect(update).toHaveBeenCalledWith(
      expect.objectContaining({
        description: "Whiteboard is broken",
        status: "open",
        user_id: "user-1",
        profile_id: "profile-1",
        contact_email: "tina@example.com",
      }),
    );
    expect(updateEq).toHaveBeenCalledWith("id", "ticket-1");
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
