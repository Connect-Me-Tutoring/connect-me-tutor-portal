/**
 * How much of a conversation travels with a Data Portal question.
 *
 * Shared by the chat, which trims before sending, and the route, which refuses
 * anything larger and trims again because it cannot trust the browser. Both
 * read the same numbers so that a long conversation is shortened, never
 * rejected.
 */

/** Characters of conversation sent with a question, newest first. */
export const HISTORY_CHAR_BUDGET = 16_000;

/** Messages sent with a question, counting the question itself. */
export const HISTORY_MAX_MESSAGES = 60;

/** Characters one question may run to. */
export const QUESTION_MAX_CHARS = 4000;

export type ChatMessage = { role: "user" | "assistant"; content: string };

/**
 * Keeps the newest messages that fit the budget and drops the rest.
 *
 * The latest message is always kept: it is the question. The kept run always
 * starts with a question too, since an answer with nothing before it reads to
 * the model as something it said unprompted.
 */
export function fitHistory<T extends ChatMessage>(
  messages: T[],
  budget = HISTORY_CHAR_BUDGET,
): T[] {
  if (messages.length === 0) return [];

  const oldest = Math.max(0, messages.length - HISTORY_MAX_MESSAGES);
  let start = messages.length - 1;
  let used = messages[start].content.length;

  while (start > oldest && used + messages[start - 1].content.length <= budget) {
    start -= 1;
    used += messages[start].content.length;
  }

  while (start < messages.length - 1 && messages[start].role !== "user") start += 1;

  return messages.slice(start);
}
