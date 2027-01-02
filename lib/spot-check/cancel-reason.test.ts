import { describe, expect, it } from "vitest";
import { cancelReasonForFamilyEmail, parseCancelReason } from "./cancel-reason";

describe("parseCancelReason", () => {
  it.each([
    ["Student cancelled with prior notice", "student_notice"],
    ["I am cancelling with prior notice", "tutor_notice"],
    ["Last Minute Emergency", "emergency"],
    ["Other Reason: my car broke down", "other"],
    ["Student Did Not Attend", "no_show"],
    ["Student did not attend without prior notice", "no_show"],
    ["I have a dentist appointment", "student_portal"],
    [null, "student_portal"],
  ] as const)("reads %j as %s", (text, expected) => {
    expect(parseCancelReason(text)).toBe(expected);
  });
});

describe("cancelReasonForFamilyEmail", () => {
  it.each([
    ["I am cancelling with prior notice", "Session was cancelled with prior notice"],
    ["Student cancelled with prior notice", "Session was cancelled with prior notice"],
    ["Last Minute Emergency", "Last Minute Emergency"],
    ["Other Reason: my car broke down", "Other Reason: my car broke down"],
    ["", undefined],
    [null, undefined],
  ])("shows %j as %j", (text, expected) => {
    expect(cancelReasonForFamilyEmail(text)).toBe(expected);
  });
});
