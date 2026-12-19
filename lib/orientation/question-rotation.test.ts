import { describe, expect, it, vi } from "vitest";
import { parseOperationsRoster, pickNextOperationsMember } from "./question-rotation";

const roster = [
  { name: "Alex P.", discordId: "1" },
  { name: "Blair Q.", discordId: "2" },
  { name: "Casey R.", discordId: "3" },
];

const next = (history: string[]) => pickNextOperationsMember(history, roster)?.name;

describe("pickNextOperationsMember", () => {
  it("starts with the first member when there is no history", () => {
    expect(next([])).toBe("Alex P.");
  });

  it("returns the member after the most recent assignee", () => {
    expect(next(["Alex P."])).toBe("Blair Q.");
    expect(next(["Alex P.", "Blair Q."])).toBe("Casey R.");
  });

  it("wraps around to the start of the roster", () => {
    expect(next(["Blair Q.", "Casey R."])).toBe("Alex P.");
  });

  it("skips blank and unrecognized cells", () => {
    expect(next(["Blair Q.", "", "Someone Else", "  "])).toBe("Casey R.");
    expect(next(["", "not on roster"])).toBe("Alex P.");
  });

  it("matches names regardless of case and surrounding whitespace", () => {
    expect(next(["  alex p. "])).toBe("Blair Q.");
  });

  it("returns null for an empty roster", () => {
    expect(pickNextOperationsMember(["Alex P."], [])).toBeNull();
  });
});

describe("parseOperationsRoster", () => {
  it("parses Name:DiscordId pairs in order", () => {
    expect(
      parseOperationsRoster(" Alex P.:100000000000000001 , Blair Q.:100000000000000002"),
    ).toEqual([
      { name: "Alex P.", discordId: "100000000000000001" },
      { name: "Blair Q.", discordId: "100000000000000002" },
    ]);
  });

  it("returns an empty roster when unset or blank", () => {
    expect(parseOperationsRoster(undefined)).toEqual([]);
    expect(parseOperationsRoster("   ")).toEqual([]);
  });

  it("skips malformed entries without logging their values", () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    expect(
      parseOperationsRoster("NoId,:100000000000000001,Bad Id:abc,Ok R.:100000000000000002,"),
    ).toEqual([{ name: "Ok R.", discordId: "100000000000000002" }]);
    expect(warnSpy).toHaveBeenCalledTimes(3);
    expect(warnSpy.mock.calls.flat().join(" ")).not.toContain("Bad Id");
    warnSpy.mockRestore();
  });
});
