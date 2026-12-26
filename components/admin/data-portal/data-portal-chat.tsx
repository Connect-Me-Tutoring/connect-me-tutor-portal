"use client";

import { useEffect, useRef, useState } from "react";
import { Bot, Loader2, Send, User } from "lucide-react";
import ManualMarkdown from "@/components/tutor/manual/ManualMarkdown";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Textarea } from "@/components/ui/textarea";
import { type ChatMessage, fitHistory, QUESTION_MAX_CHARS } from "@/lib/data-portal/chat-history";
import { cn } from "@/lib/utils";

/**
 * Ask a question about the figures above.
 *
 * The answer streams back as Markdown. Nothing here posts the numbers: the
 * route reloads them itself, so the only thing travelling up is the question
 * and which range the page is showing.
 */

const SUGGESTIONS = [
  "Which subjects look worst staffed right now?",
  "Where are we losing students between signing up and a first session?",
  "Has session volume moved over this range, or is it flat?",
];

export function DataPortalChat({ dateRange, ready }: { dateRange: string; ready: boolean }) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [draft, setDraft] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const requestRef = useRef<AbortController | null>(null);

  // Leaving the page stops an answer still being written, and what it costs.
  useEffect(() => () => requestRef.current?.abort(), []);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages, pending]);

  const ask = async (question: string) => {
    const trimmed = question.trim();
    if (!trimmed || pending) return;

    const history = [...messages, { role: "user" as const, content: trimmed }];
    setMessages(history);
    setDraft("");
    setError(null);
    setPending(true);

    const controller = new AbortController();
    requestRef.current = controller;
    let answer = "";

    // A question with no answer goes back in the box to try again. Left in the
    // conversation, it would be sent along with every later question.
    const fail = (message: string) => {
      setError(message);
      if (answer.trim().length > 0) return;
      setMessages(messages);
      setDraft(trimmed);
    };

    try {
      const response = await fetch("/api/admin/data-portal/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ messages: fitHistory(history), dateRange }),
        signal: controller.signal,
      });

      if (!response.ok || !response.body) {
        const payload = await response.json().catch(() => null);
        fail(payload?.error ?? "The answer could not be generated.");
        return;
      }

      // Show the answer as it arrives rather than after it finishes.
      setMessages([...history, { role: "assistant", content: "" }]);
      const reader = response.body.getReader();
      const decoder = new TextDecoder();

      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        answer += decoder.decode(value, { stream: true });
        setMessages([...history, { role: "assistant", content: answer }]);
      }

      // A stream that opens and closes with nothing in it is a failure the
      // status code could not tell us about, since the headers were already
      // sent. Do not leave an empty answer sitting there.
      if (answer.trim().length === 0) fail("The answer came back empty. Try asking again.");
    } catch {
      if (!controller.signal.aborted) fail("The answer could not be generated.");
    } finally {
      setPending(false);
    }
  };

  return (
    <Card role="region" aria-labelledby="dp-chat-heading">
      <CardHeader>
        <CardTitle id="dp-chat-heading" className="text-lg">
          Ask about these figures
        </CardTitle>
        <CardDescription>
          Answers use the figures above and Connect Me&apos;s own analyses. AI can make mistakes, so
          check anything important.
        </CardDescription>
      </CardHeader>

      <CardContent className="space-y-4">
        {messages.length === 0 ? (
          <div className="flex flex-wrap gap-2">
            {SUGGESTIONS.map((suggestion) => (
              <Button
                key={suggestion}
                type="button"
                variant="outline"
                size="sm"
                className="h-auto whitespace-normal py-2 text-left font-normal"
                onClick={() => void ask(suggestion)}
                disabled={!ready || pending}
              >
                {suggestion}
              </Button>
            ))}
          </div>
        ) : (
          <ol className="max-h-96 space-y-4 overflow-y-auto">
            {messages.map((message, index) => {
              const asked = message.role === "user";
              return (
                <li
                  key={index}
                  className={cn("flex items-start gap-3", asked && "flex-row-reverse")}
                >
                  <span
                    className={cn(
                      "flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-white",
                      asked ? "bg-connect-me-blue-3" : "bg-connect-me-gray-2",
                    )}
                  >
                    {asked ? (
                      <User aria-hidden="true" className="h-4 w-4" />
                    ) : (
                      <Bot aria-hidden="true" className="h-4 w-4" />
                    )}
                    <span className="sr-only">{asked ? "You" : "Assistant"}</span>
                  </span>
                  <div
                    className={cn(
                      "min-w-0 max-w-[85%] break-words rounded-lg px-4 py-2 text-sm",
                      asked ? "whitespace-pre-wrap bg-connect-me-blue-3 text-white" : "bg-muted",
                    )}
                  >
                    {asked ? (
                      message.content
                    ) : message.content ? (
                      <ManualMarkdown>{message.content}</ManualMarkdown>
                    ) : pending ? (
                      <span className="text-muted-foreground">Reading the figures...</span>
                    ) : null}
                  </div>
                </li>
              );
            })}
            <div ref={endRef} />
          </ol>
        )}

        {error ? (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        ) : null}

        <form
          className="flex items-end gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            void ask(draft);
          }}
        >
          <Textarea
            aria-label="Question"
            className="min-h-[60px] flex-1"
            value={draft}
            rows={2}
            maxLength={QUESTION_MAX_CHARS}
            placeholder={ready ? "Ask a question about these figures" : "Waiting for the figures"}
            disabled={!ready || pending}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => {
              // Enter sends, shift+enter keeps writing.
              if (event.key === "Enter" && !event.shiftKey) {
                event.preventDefault();
                void ask(draft);
              }
            }}
          />
          <Button
            type="submit"
            className="gap-2 bg-connect-me-blue-3 hover:bg-connect-me-blue-4"
            disabled={!ready || pending || draft.trim().length === 0}
          >
            {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
            Ask
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}
