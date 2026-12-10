import { describe, expect, it } from "vitest";
import { parseCancelReason } from "./cancel-reason";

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
