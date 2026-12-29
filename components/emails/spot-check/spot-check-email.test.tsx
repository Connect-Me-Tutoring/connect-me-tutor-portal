import React from "react";
import { render } from "@react-email/components";
import { describe, expect, it } from "vitest";
import type { SpotCheckEmailType } from "@/lib/spot-check/decide";
import SpotCheckEmail from "./spot-check-email";

const base = {
  tutorFirstName: "Sam",
  studentFirstName: "Jamie",
  sessionDay: "Tuesday, 12/01",
  sessionTime: "4:00 PM ET",
  minutesTogether: 18,
  activeStrikes: 2,
  earlierLateCancel: "Tuesday, 11/17 with Jamie",
};

const text = async (type: SpotCheckEmailType) =>
  (await render(<SpotCheckEmail type={type} {...base} />, { plainText: true })).replace(
    /\s+/g,
    " ",
  );

const MISTAKE = "If you believe this is a mistake, reply to this email";

describe("SpotCheckEmail", () => {
  it("asks both people what happened when a session didn't happen", async () => {
    const body = await text("did_not_happen");
    expect(body).toContain("Hi Sam and Jamie,");
    expect(body).toContain("didn't appear to happen");
    expect(body).not.toContain(MISTAKE);
  });

  it("states the minutes and that no hour is given for a short session", async () => {
    const body = await text("too_short");
    expect(body).toContain("lasted about 18 minutes");
    expect(body).toContain("at least 30 minutes");
    expect(body).toContain(MISTAKE);
  });

  it("offers to switch a mistaken Complete to a no-show", async () => {
    const body = await text("revoke_marked_complete");
    expect(body).toContain("Jamie never joined");
    expect(body).toContain('switch it to "Student Did Not Attend"');
    expect(body).toContain(MISTAKE);
  });

  it("explains the 15-minute wait when removing an hour", async () => {
    const body = await text("revoke_no_wait");
    expect(body).toContain("wait at least 15 minutes");
    expect(body).toContain(MISTAKE);
  });

  it("shows the strike count on a tutor no-show", async () => {
    const body = await text("tutor_no_show");
    expect(body).toContain("Jamie waited in the Zoom meeting");
    expect(body).toContain("You now have 2 active strikes");
    expect(body).toContain("expire after 3 months");
    expect(body).toContain(MISTAKE);
  });

  it("makes clear a first late cancel is only a warning", async () => {
    const body = await text("late_cancel_warning");
    expect(body).toContain("warning only: no strike has been added");
    expect(body).toContain("within 60 days");
    expect(body).toContain(MISTAKE);
  });

  it("lists both late cancels on a strike", async () => {
    const body = await text("late_cancel_strike");
    expect(body).toContain("Tuesday, 11/17 with Jamie");
    expect(body).toContain("Tuesday, 12/01 with Jamie");
    expect(body).toContain("You now have 2 active strikes");
  });

  it("is gentle about an emergency and adds no strike", async () => {
    const body = await text("emergency");
    expect(body).toContain("We hope everything is okay");
    expect(body).toContain("no strike has been added");
    expect(body).not.toContain(MISTAKE);
  });

  it("signs every email from operations", async () => {
    expect(await text("emergency")).toContain("Connect Me Operations");
  });
});
