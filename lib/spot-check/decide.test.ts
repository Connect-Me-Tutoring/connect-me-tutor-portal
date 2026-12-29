import { describe, expect, it } from "vitest";
import {
  decideCancel,
  decideRevokeRecheck,
  decideZoom,
  heldMinutesFor,
  type CancelCheckInput,
  type ZoomCheckInput,
} from "./decide";

const zoom = (over: Partial<ZoomCheckInput> = {}): ZoomCheckInput => ({
  status: "Unconfirmed",
  hasZoomData: true,
  meetingLinked: true,
  zoomWorkingThatDay: true,
  tutorMinutes: 0,
  studentMinutes: 0,
  togetherMinutes: 0,
  tutorJoined: false,
  unknownPresent: false,
  activeStrikes: 0,
  ...over,
});

describe("heldMinutesFor: what counts as held for the session's length", () => {
  it.each([
    [60, 30],
    [90, 30],
    [45, 23],
    [30, 15],
    [5, 5],
    [0, 30],
  ])("a %i-minute session needs %i minutes together", (scheduled, needed) =>
    expect(heldMinutesFor(scheduled)).toBe(needed),
  );

  it("a 30-minute session with 25 minutes together is held, not too short", () => {
    const d = decideZoom(
      zoom({
        status: "Complete",
        scheduledMinutes: 30,
        togetherMinutes: 25,
        tutorMinutes: 28,
        studentMinutes: 25,
        tutorJoined: true,
      }),
    );
    expect(d.outcome).toBe("held");
  });

  it("an hour-long session still needs 30 minutes", () => {
    const d = decideZoom(
      zoom({
        status: "Complete",
        scheduledMinutes: 60,
        togetherMinutes: 25,
        tutorMinutes: 28,
        studentMinutes: 25,
        tutorJoined: true,
      }),
    );
    expect(d.outcome).toBe("too_short");
  });
});

describe("decideZoom: one test per row of the Zoom tree", () => {
  it.each(["Cancelled", "Rescheduled", "Sub-Request", "Hour Revoked"] as const)(
    "row 1: skips %s sessions",
    (status) => expect(decideZoom(zoom({ status })).outcome).toBe("skipped"),
  );

  it("row 2: no Zoom data and no meeting linked goes to operations, with no email", () => {
    const d = decideZoom(zoom({ hasZoomData: false, meetingLinked: false, status: "Complete" }));
    expect(d).toMatchObject({
      outcome: "ops_review",
      email: null,
      revokeHour: false,
      strike: false,
    });
  });

  it("row 2: no Zoom data on a day Zoom recorded nothing goes to operations", () => {
    const d = decideZoom(zoom({ hasZoomData: false, zoomWorkingThatDay: false }));
    expect(d.outcome).toBe("ops_review");
  });

  it("no Zoom data while Zoom was working counts as nobody joining", () => {
    expect(decideZoom(zoom({ hasZoomData: false })).outcome).toBe("did_not_happen");
  });

  it.each(["Complete", "Student Did Not Attend"] as const)(
    "no Zoom data never takes the hour from a %s session",
    (status) =>
      expect(decideZoom(zoom({ hasZoomData: false, status }))).toMatchObject({
        outcome: "ops_review",
        email: null,
        revokeHour: false,
        strike: false,
      }),
  );

  it("row 3: 30+ minutes together is held", () => {
    const d = decideZoom(
      zoom({
        status: "Complete",
        togetherMinutes: 30,
        tutorMinutes: 45,
        studentMinutes: 30,
        tutorJoined: true,
      }),
    );
    expect(d).toMatchObject({ outcome: "held", email: null, revokeHour: false });
  });

  it("row 4: 5-29 minutes is too short, emails both, and revokes a claimed hour", () => {
    const d = decideZoom(
      zoom({
        status: "Complete",
        togetherMinutes: 5,
        tutorMinutes: 10,
        studentMinutes: 5,
        tutorJoined: true,
      }),
    );
    expect(d).toMatchObject({
      outcome: "too_short",
      email: "too_short",
      recipients: "tutor_and_student",
      revokeHour: true,
      strike: false,
    });
  });

  it("row 4: too short with no exit form yet emails but has nothing to revoke", () => {
    const d = decideZoom(
      zoom({ togetherMinutes: 29, tutorMinutes: 29, studentMinutes: 29, tutorJoined: true }),
    );
    expect(d).toMatchObject({ outcome: "too_short", revokeHour: false });
  });

  it("row 5: the student waited 15+ minutes and the tutor never joined: strike", () => {
    const d = decideZoom(zoom({ studentMinutes: 15 }));
    expect(d).toMatchObject({
      outcome: "tutor_no_show",
      email: "tutor_no_show",
      recipients: "tutor",
      strike: true,
      ticket: null,
    });
  });

  it("row 5: a tutor no-show that brings them to 3 active strikes opens a ticket", () => {
    expect(decideZoom(zoom({ studentMinutes: 20, activeStrikes: 2 })).ticket).toBe("strikes");
  });

  it("row 5: a tutor who joined late isn't a no-show", () => {
    const d = decideZoom(zoom({ studentMinutes: 20, tutorMinutes: 1, tutorJoined: true }));
    expect(d.outcome).toBe("did_not_happen");
  });

  it.each(["Complete", "Student Did Not Attend"] as const)(
    "a %s hour goes to operations when the student waited and left before a late tutor joined",
    (status) => {
      const d = decideZoom(
        zoom({ status, studentMinutes: 20, tutorMinutes: 35, tutorJoined: true }),
      );
      expect(d).toMatchObject({ outcome: "ops_review", revokeHour: false, email: null });
    },
  );

  it.each(["Complete", "Student Did Not Attend"] as const)(
    "a %s hour never counts as a student no-show when the student was there briefly",
    (status) => {
      const base = { status, studentMinutes: 10, togetherMinutes: 2, tutorJoined: true };
      expect(decideZoom(zoom({ ...base, tutorMinutes: 52 })).outcome).toBe("ops_review");
      expect(decideZoom(zoom({ ...base, tutorMinutes: 8 })).outcome).toBe("revoke_no_wait");
    },
  );

  it("row 6: a student no-show with the tutor waiting 15+ minutes keeps the hour", () => {
    const d = decideZoom(
      zoom({ status: "Student Did Not Attend", tutorMinutes: 15, tutorJoined: true }),
    );
    expect(d).toMatchObject({ outcome: "valid_no_show", email: null, revokeHour: false });
  });

  it("row 7: Complete with the tutor waiting but no student revokes and asks to resubmit", () => {
    const d = decideZoom(zoom({ status: "Complete", tutorMinutes: 25, tutorJoined: true }));
    expect(d).toMatchObject({
      outcome: "revoke_marked_complete",
      email: "revoke_marked_complete",
      revokeHour: true,
    });
  });

  it("row 8: a claimed hour with the tutor waiting under 15 minutes is revoked", () => {
    for (const status of ["Complete", "Student Did Not Attend"] as const) {
      const d = decideZoom(zoom({ status, tutorMinutes: 14, tutorJoined: true }));
      expect(d).toMatchObject({
        outcome: "revoke_no_wait",
        email: "revoke_no_wait",
        revokeHour: true,
      });
    }
  });

  it("row 9: no exit form and no session emails both", () => {
    expect(decideZoom(zoom())).toMatchObject({
      outcome: "did_not_happen",
      email: "did_not_happen",
      recipients: "tutor_and_student",
    });
  });

  it("an unidentified person blocks any penalty when the tutor or student looks absent", () => {
    const d = decideZoom(
      zoom({ status: "Complete", tutorMinutes: 40, tutorJoined: true, unknownPresent: true }),
    );
    expect(d).toMatchObject({
      outcome: "ops_review",
      revokeHour: false,
      strike: false,
      email: null,
    });
  });

  it.each([1, 10])(
    "goes to operations when the tutor drops after %i minutes and may have rejoined unnamed",
    (minutes) => {
      const d = decideZoom(
        zoom({
          status: "Complete",
          tutorMinutes: minutes,
          studentMinutes: 45,
          togetherMinutes: minutes,
          tutorJoined: true,
          unknownPresent: true,
        }),
      );
      expect(d).toMatchObject({ outcome: "ops_review", revokeHour: false, email: null });
    },
  );

  it("an unidentified extra person doesn't matter when the session was held", () => {
    const d = decideZoom(
      zoom({
        togetherMinutes: 45,
        tutorMinutes: 50,
        studentMinutes: 45,
        tutorJoined: true,
        unknownPresent: true,
      }),
    );
    expect(d.outcome).toBe("held");
  });

  it("boundaries: exactly 5 minutes is too short, 4 is not, 30 is held", () => {
    const base = { tutorMinutes: 40, studentMinutes: 40, tutorJoined: true };
    expect(decideZoom(zoom({ ...base, togetherMinutes: 4 })).outcome).toBe("did_not_happen");
    expect(decideZoom(zoom({ ...base, togetherMinutes: 5 })).outcome).toBe("too_short");
    expect(decideZoom(zoom({ ...base, togetherMinutes: 29 })).outcome).toBe("too_short");
    expect(decideZoom(zoom({ ...base, togetherMinutes: 30 })).outcome).toBe("held");
  });
});

describe("decideRevokeRecheck", () => {
  it("revokes a Complete form submitted after a failed check", () => {
    const d = decideRevokeRecheck(zoom({ status: "Complete", tutorMinutes: 3, tutorJoined: true }));
    expect(d).toMatchObject({
      outcome: "revoke_no_wait",
      revokeHour: true,
      email: "revoke_no_wait",
    });
  });

  it("revokes a too-short session's claimed hour without a second email", () => {
    const d = decideRevokeRecheck(
      zoom({
        status: "Complete",
        togetherMinutes: 10,
        tutorMinutes: 10,
        studentMinutes: 10,
        tutorJoined: true,
      }),
    );
    expect(d).toMatchObject({ outcome: "too_short", revokeHour: true, email: null });
  });

  it("doesn't strike a tutor no-show twice, but revokes the hour they claimed", () => {
    const d = decideRevokeRecheck(zoom({ status: "Complete", studentMinutes: 20 }));
    expect(d).toMatchObject({
      outcome: "tutor_no_show",
      revokeHour: true,
      strike: false,
      email: null,
    });
  });

  it("leaves a valid no-show alone", () => {
    const d = decideRevokeRecheck(
      zoom({ status: "Student Did Not Attend", tutorMinutes: 20, tutorJoined: true }),
    );
    expect(d).toMatchObject({ outcome: "valid_no_show", revokeHour: false });
  });

  it("does nothing while there's still no exit form", () => {
    expect(decideRevokeRecheck(zoom()).outcome).toBe("skipped");
  });
});

const start = new Date("2026-12-03T21:00:00.000Z");
const minutesFromStart = (m: number) => new Date(start.getTime() + m * 60_000);
const cancel = (over: Partial<CancelCheckInput> = {}): CancelCheckInput => ({
  reason: "student_notice",
  cancelledAt: minutesFromStart(30),
  sessionStart: start,
  lateCancels: 0,
  emergencies: 0,
  activeStrikes: 0,
  ...over,
});

describe("decideCancel: one test per row of the cancellation tree", () => {
  it("row 1: an emergency 2 hours or less before start emails the tutor, no strike", () => {
    for (const minutes of [-120, -30, 60]) {
      const d = decideCancel(
        cancel({ reason: "emergency", cancelledAt: minutesFromStart(minutes) }),
      );
      expect(d).toMatchObject({
        outcome: "emergency",
        email: "emergency",
        strike: false,
        ticket: null,
      });
    }
  });

  it("row 1: the third emergency in the window opens a ticket", () => {
    const d = decideCancel(cancel({ reason: "emergency", emergencies: 2 }));
    expect(d).toMatchObject({
      outcome: "emergency_ticket",
      email: "emergency",
      ticket: "emergencies",
    });
  });

  it("row 2: cancelled before the start time is fine, emergencies more than 2 hours ahead too", () => {
    expect(decideCancel(cancel({ cancelledAt: minutesFromStart(-1) })).outcome).toBe(
      "cancel_on_time",
    );
    expect(
      decideCancel(cancel({ reason: "emergency", cancelledAt: minutesFromStart(-121) })).outcome,
    ).toBe("cancel_on_time");
  });

  it("row 3: a first late cancel gets a warning email, no strike", () => {
    for (const reason of ["student_notice", "tutor_notice", "other"] as const) {
      expect(decideCancel(cancel({ reason }))).toMatchObject({
        outcome: "late_cancel_warning",
        email: "late_cancel_warning",
        strike: false,
      });
    }
  });

  it("row 4: a second late cancel in the window is a strike", () => {
    expect(decideCancel(cancel({ lateCancels: 1 }))).toMatchObject({
      outcome: "late_cancel_strike",
      email: "late_cancel_strike",
      strike: true,
      ticket: null,
    });
  });

  it("row 4: a strike that makes 3 active opens a ticket", () => {
    expect(decideCancel(cancel({ lateCancels: 1, activeStrikes: 2 })).ticket).toBe("strikes");
  });

  it("never penalizes the tutor for a student's own cancellation or a student no-show", () => {
    expect(decideCancel(cancel({ reason: "student_portal" })).outcome).toBe("not_checked");
    expect(decideCancel(cancel({ reason: "no_show" })).outcome).toBe("not_checked");
  });
});
