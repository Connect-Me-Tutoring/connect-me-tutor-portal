import { describe, expect, it } from "vitest";
import { isPlaceholderName, matchName, nameWords } from "./names";

describe("nameWords", () => {
  it("drops accents and punctuation", () => {
    expect(nameWords("Md. Khalid Rayhan-Nazeeb")).toEqual(["md", "khalid", "rayhan", "nazeeb"]);
    expect(nameWords("José Peña")).toEqual(["jose", "pena"]);
    expect(nameWords("Dinesh A/L Nagarathanam")).toEqual(["dinesh", "a", "l", "nagarathanam"]);
  });
});

describe("isPlaceholderName", () => {
  it.each([
    "iPhone (7)",
    "My iPad",
    "Galaxy S21",
    "Zoom user",
    "User",
    "Guest 3",
    "MacBook Pro",
    "1234",
    "",
  ])("treats %j as a placeholder", (name) => expect(isPlaceholderName(name)).toBe(true));
  it.each(["Sam Lee", "Jamie", "Mitanshi K", "Iphigenia Stone"])(
    "treats %j as a real name",
    (name) => expect(isPlaceholderName(name)).toBe(false),
  );
});

describe("matchName", () => {
  const dinesh = { firstName: "Dinesh", lastName: "A/L Nagarathanam" };
  const khalid = { firstName: "Md. Khalid", lastName: "Rayhan Nazeeb" };
  const mitanshi = { firstName: "Mitanshi", lastName: "Kumar" };

  it("matches the full name in either order", () => {
    expect(matchName("Mitanshi Kumar", mitanshi)).toBe("full");
    expect(matchName("kumar mitanshi", mitanshi)).toBe("full");
    expect(matchName("Dinesh A/L Nagarathanam", dinesh)).toBe("full");
  });

  it("matches a first-name word plus a last-name word", () => {
    expect(matchName("Khalid Nazeeb", khalid)).toBe("first_last");
    expect(matchName("Nagarathanam, Dinesh", dinesh)).toBe("first_last");
  });

  it("matches a first name plus the last initial", () => {
    expect(matchName("Mitanshi K", mitanshi)).toBe("first_initial");
    expect(matchName("Dinesh N", dinesh)).toBe("first_initial");
  });

  it("matches a first name alone", () => {
    expect(matchName("Mitanshi", mitanshi)).toBe("first");
    expect(matchName("Mitanshi's iPad", mitanshi)).toBe("first");
  });

  it("doesn't match on filler words or another first name", () => {
    expect(matchName("Md Hassan", khalid)).toBeNull();
    expect(matchName("Priya Kumar", mitanshi)).toBeNull();
  });
});
