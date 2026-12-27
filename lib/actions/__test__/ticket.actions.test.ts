import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const mockInsert = vi.fn();
vi.mock("@/lib/supabase/server", () => ({
  createClient: vi.fn().mockResolvedValue({ from: () => ({ insert: mockInsert }) }),
}));

const requireAuthenticatedProfile = vi.fn();
vi.mock("../auth/authz.server", () => ({
  requireAdmin: vi.fn(),
  requireAuthenticatedProfile: () => requireAuthenticatedProfile(),
}));

vi.mock("@/lib/posthog", () => ({
  logError: vi.fn().mockResolvedValue(undefined),
  logEvent: vi.fn().mockResolvedValue(undefined),
}));

const mockSendMail = vi.fn();
vi.mock("@/lib/email/mailer", () => ({
  sendMail: (...args: unknown[]) => mockSendMail(...args),
}));

const { submitTicket } = await import("../ticket/server.actions");

const TICKET = {
  category: "technical",
  urgency: "high",
  subject: "Zoom link missing",
  description: "The link is missing for my Tuesday session.",
} as const;

const signInAs = (profileEmail: string | null, userEmail?: string) =>
  requireAuthenticatedProfile.mockResolvedValue({
    user: { id: "user-1", email: userEmail },
    profile: {
      id: "profile-1",
      email: profileEmail,
      firstName: "Test",
      lastName: "Tutor",
      role: "Tutor",
    },
  });

describe("submitTicket email recipients", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("TECH_EMAIL", "tech@example.com");
    vi.stubEnv("OPERATIONS_EMAIL", "ops@example.com");
    mockInsert.mockReturnValue({
      select: () => ({ single: async () => ({ data: { id: "ticket-1" }, error: null }) }),
    });
    mockSendMail.mockResolvedValue({ data: { id: "email-1" }, error: null });
    signInAs("tutor@example.com");
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.useRealTimers();
  });

  it("emails the submitter with only the tech team cc'd", async () => {
    await expect(submitTicket(TICKET)).resolves.toEqual({ ok: true, ticketId: "ticket-1" });

    expect(mockSendMail).toHaveBeenCalledTimes(1);
    expect(mockSendMail).toHaveBeenCalledWith(
      expect.objectContaining({ to: "tutor@example.com", cc: ["tech@example.com"] }),
    );
  });

  it.each([
    ["unset", undefined],
    ["empty", ""],
  ])("cc's operations when TECH_EMAIL is %s", async (_label, value) => {
    vi.stubEnv("TECH_EMAIL", value);
    await submitTicket(TICKET);

    expect(mockSendMail).toHaveBeenCalledWith(
      expect.objectContaining({ to: "tutor@example.com", cc: ["ops@example.com"] }),
    );
  });

  it.each([
    ["the tech team", "tech@example.com", "tech@example.com"],
    ["operations when TECH_EMAIL is unset", undefined, "ops@example.com"],
  ])("without a contact email, sends only to %s", async (_label, techEmail, expected) => {
    vi.stubEnv("TECH_EMAIL", techEmail);
    signInAs(null);
    await submitTicket(TICKET);

    expect(mockSendMail).toHaveBeenCalledWith(
      expect.objectContaining({ to: expected, cc: undefined }),
    );
  });

  it("keeps the ticket when the email keeps failing", async () => {
    vi.useFakeTimers();
    vi.spyOn(console, "error").mockImplementation(() => {});
    mockSendMail.mockResolvedValue({ data: null, error: new Error("Resend is down") });

    const result = submitTicket(TICKET);
    await vi.runAllTimersAsync();

    await expect(result).resolves.toEqual({ ok: true, ticketId: "ticket-1" });
  });
});
