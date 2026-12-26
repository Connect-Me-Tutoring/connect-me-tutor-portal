import { describe, expect, it } from "vitest";
import { fitHistory, HISTORY_CHAR_BUDGET, HISTORY_MAX_MESSAGES } from "./chat-history";

const user = (content: string) => ({ role: "user" as const, content });
const assistant = (content: string) => ({ role: "assistant" as const, content });

describe("fitHistory", () => {
  it("keeps everything that fits", () => {
    const messages = [user("a"), assistant("b"), user("c")];
    expect(fitHistory(messages, 100)).toEqual(messages);
  });

  it("drops the oldest messages first", () => {
    const messages = [
      user("x".repeat(50)),
      assistant("y".repeat(50)),
      user("q"),
      assistant("r"),
      user("s"),
    ];
    expect(fitHistory(messages, 60)).toEqual([user("q"), assistant("r"), user("s")]);
  });

  it("always keeps the question, even when it alone is over budget", () => {
    expect(fitHistory([assistant("a"), user("z".repeat(200))], 10)).toEqual([
      user("z".repeat(200)),
    ]);
  });

  it("never starts with an answer", () => {
    const messages = [user("x".repeat(50)), assistant("r"), user("s")];
    expect(fitHistory(messages, 10)).toEqual([user("s")]);
  });

  it("keeps a long run of short messages within the count the route accepts", () => {
    const messages = [
      ...Array.from({ length: 100 }, (_, i) => (i % 2 ? assistant("a") : user("q"))),
      user("last"),
    ];
    const kept = fitHistory(messages);
    expect(kept.length).toBeLessThanOrEqual(HISTORY_MAX_MESSAGES);
    expect(kept[0].role).toBe("user");
    expect(kept.at(-1)).toEqual(user("last"));
  });

  it("drops an answer too long for the route to accept", () => {
    const messages = [user("q"), assistant("x".repeat(HISTORY_CHAR_BUDGET + 1)), user("next")];
    expect(fitHistory(messages)).toEqual([user("next")]);
  });
});
