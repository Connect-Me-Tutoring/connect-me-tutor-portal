import { describe, expect, it } from "vitest";
import { render } from "@react-email/components";
import {
  buildAuthEmails,
  type SendEmailHookPayload,
  UnsendableAuthEmailError,
} from "./build-emails";

const SITE = "https://portal.example.com";

function payload(
  type: string,
  emailData: Partial<SendEmailHookPayload["email_data"]> = {},
  user: Partial<SendEmailHookPayload["user"]> = {},
): SendEmailHookPayload {
  return {
    user: {
      id: "user-1",
      email: "ada@example.com",
      user_metadata: { first_name: "Ada" },
      ...user,
    },
    email_data: {
      email_action_type: type,
      token: "123456",
      token_hash: "hash-a",
      token_new: "",
      token_hash_new: "",
      redirect_to: SITE,
      site_url: SITE,
      ...emailData,
    },
  };
}

async function html(type: string, emailData = {}, user = {}) {
  const [email] = buildAuthEmails(payload(type, emailData, user), SITE);
  return render(email.react);
}

function confirmLink(hash: string, type: string, next: string) {
  const params = new URLSearchParams({ token_hash: hash, type, next });
  // React escapes & in attributes.
  return `${SITE}/auth/confirm?${params.toString()}`.replaceAll("&", "&amp;");
}

describe("buildAuthEmails", () => {
  it.each(["magiclink", "email"])("sends the login code for %s", async (type) => {
    const emails = buildAuthEmails(payload(type), SITE);
    expect(emails).toHaveLength(1);
    expect(emails[0]).toMatchObject({ to: "ada@example.com", subject: "Your Verification Code" });
    const body = await render(emails[0].react);
    expect(body).toContain("123456");
    expect(body).toContain("One-time login code");
  });

  it("sends an invite link that lands on /set-password", async () => {
    const [email] = buildAuthEmails(payload("invite"), SITE);
    expect(email.subject).toBe("Welcome to Connect Me!");
    expect(await render(email.react)).toContain(confirmLink("hash-a", "invite", "/set-password"));
  });

  it("sends signup confirmations as type=email, like the old dashboard template", async () => {
    const [email] = buildAuthEmails(payload("signup"), SITE);
    expect(email.subject).toBe("Welcome to Connect Me: confirm your signup");
    expect(await render(email.react)).toContain(confirmLink("hash-a", "email", "/set-password"));
  });

  it("adds the code to a signup email, for the code pages that trigger one", async () => {
    const body = await html("signup", { token: "246810" });
    expect(body).toContain("246810");
    expect(body).toContain(confirmLink("hash-a", "email", "/set-password"));
  });

  it("keeps the code out of an invite", async () => {
    expect(await html("invite")).not.toContain("123456");
  });

  it("sends a recovery link that lands on /set-password", async () => {
    const [email] = buildAuthEmails(payload("recovery"), SITE);
    expect(email.subject).toBe("Reset Your Password");
    expect(await render(email.react)).toContain(confirmLink("hash-a", "recovery", "/set-password"));
  });

  it("sends the reauthentication code", async () => {
    expect(await html("reauthentication", { token: "654321" })).toContain("654321");
  });

  describe("email_change", () => {
    const user = { email: "old@example.com", new_email: "new@example.com" };

    it("pairs token_hash_new with the current address and token_hash with the new one", async () => {
      const emails = buildAuthEmails(
        payload("email_change", { token_hash: "for-new", token_hash_new: "for-current" }, user),
        SITE,
      );
      expect(emails.map((e) => e.to)).toEqual(["old@example.com", "new@example.com"]);
      expect(await render(emails[0].react)).toContain(
        confirmLink("for-current", "email_change", "/dashboard/settings"),
      );
      expect(await render(emails[1].react)).toContain(
        confirmLink("for-new", "email_change", "/dashboard/settings"),
      );
    });

    it("only emails the new address when secure email change is off", async () => {
      const emails = buildAuthEmails(
        payload("email_change", { token_hash: "for-new", token_hash_new: "" }, user),
        SITE,
      );
      expect(emails.map((e) => e.to)).toEqual(["new@example.com"]);
      expect(await render(emails[0].react)).toContain(
        confirmLink("for-new", "email_change", "/dashboard/settings"),
      );
    });
  });

  it("sends the email-changed notice to the old address too", async () => {
    const emails = buildAuthEmails(
      payload("email_changed_notification", { token: "", old_email: "old@example.com" }),
      SITE,
    );
    expect(emails.map((e) => e.to)).toEqual(["old@example.com", "ada@example.com"]);
  });

  it("sends security notices", async () => {
    const [email] = buildAuthEmails(
      payload("email_changed_notification", { token: "", old_email: "old@example.com" }),
      SITE,
    );
    expect(email.subject).toBe("Your Connect Me login email was changed");
    const body = await render(email.react);
    expect(body).toContain("old@example.com");
    expect(body).not.toContain("123456");
  });

  it("still delivers a code for an action type it doesn't know", async () => {
    const [email] = buildAuthEmails(payload("some_future_type"), SITE);
    expect(await render(email.react)).toContain("123456");
  });

  it("refuses an unknown type with no code", () => {
    expect(() => buildAuthEmails(payload("some_future_type", { token: "" }), SITE)).toThrow(
      UnsendableAuthEmailError,
    );
  });

  it("refuses a login email with no address", () => {
    expect(() => buildAuthEmails(payload("magiclink", {}, { email: "" }), SITE)).toThrow(
      UnsendableAuthEmailError,
    );
  });
});
