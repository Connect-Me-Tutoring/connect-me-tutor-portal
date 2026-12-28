import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  resolve: vi.fn(),
  calls: [] as unknown[][],
  results: [] as { data?: unknown; error?: unknown }[],
  upload: vi.fn(),
  remove: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/posthog", () => ({ logEvent: vi.fn(), logError: vi.fn() }));
vi.mock("@/lib/zoom/resolve-transcript-session.server", () => ({
  resolveTranscriptSession: mocks.resolve,
}));
// Each query takes the next queued result.
vi.mock("@/lib/supabase/server", () => ({
  createAdminClient: async () => ({
    from: () => {
      const query: any = new Proxy(
        {},
        {
          get: (_target, method: string) =>
            method === "then"
              ? (done: (value: unknown) => void) =>
                  done(mocks.results.shift() ?? { data: null, error: null })
              : (...args: unknown[]) => {
                  mocks.calls.push([method, ...args]);
                  return query;
                },
        },
      );
      return query;
    },
    storage: { from: () => ({ upload: mocks.upload, remove: mocks.remove }) },
  }),
}));

const { recordZoomTranscripts, processPendingTranscripts, purgeDeletedTranscripts } =
  await import("./session-transcripts.server");

const notification = {
  download_token: "token",
  payload: {
    object: {
      id: 123,
      uuid: "meeting",
      start_time: "2026-01-05T16:00:00Z",
      duration: 60,
      recording_files: [
        { id: "f1", file_type: "TRANSCRIPT", download_url: "https://zoom.us/rec/f1" },
      ],
    },
  },
};
const calls = (method: string) => mocks.calls.filter(([name]) => name === method);
const due = {
  id: "row",
  attempts: 0,
  download_url: "https://us02web.zoom.us/rec/f1",
  download_token: "token",
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.unstubAllGlobals();
  mocks.calls.length = 0;
  mocks.results.length = 0;
  mocks.upload.mockResolvedValue({ error: null });
  mocks.remove.mockResolvedValue({ error: null });
});

describe("recordZoomTranscripts", () => {
  it("saves a matched transcript once, using the meeting's times if the file has none", async () => {
    mocks.resolve.mockResolvedValue({ status: "matched", sessionId: "s1" });
    expect(await recordZoomTranscripts(notification)).toBe(1);
    expect(mocks.resolve).toHaveBeenCalledWith(
      "123",
      "2026-01-05T16:00:00Z",
      "2026-01-05T17:00:00.000Z",
    );
    expect(calls("upsert")[0][1]).toMatchObject({ zoom_file_id: "f1", session_id: "s1" });
    expect(calls("upsert")[0][2]).toEqual({ onConflict: "zoom_file_id", ignoreDuplicates: true });
  });

  it("keeps nothing from a room that isn't a tutoring room", async () => {
    mocks.resolve.mockResolvedValue({ status: "unknown_room" });
    expect(await recordZoomTranscripts(notification)).toBe(0);
    expect(calls("upsert")).toHaveLength(0);
  });

  it("throws when the row can't be saved, so Zoom retries", async () => {
    mocks.resolve.mockResolvedValue({ status: "unmatched" });
    mocks.results.push({ error: new Error("timeout") });
    await expect(recordZoomTranscripts(notification)).rejects.toThrow("timeout");
  });
});

describe("processPendingTranscripts", () => {
  const queue = () => mocks.results.push({ data: [due] }, { data: [{ id: "row" }] });

  it("stores the file and clears Zoom's credentials", async () => {
    queue();
    const fetch = vi.fn().mockResolvedValue(new Response("WEBVTT\n\nhello"));
    vi.stubGlobal("fetch", fetch);
    expect(await processPendingTranscripts()).toEqual({ completed: 1, failed: 0 });
    expect(fetch.mock.calls[0][1].headers).toEqual({ Authorization: "Bearer token" });
    expect(mocks.upload.mock.calls[0][0]).toBe("row.vtt");
    expect(calls("update").at(-1)![1]).toMatchObject({
      processing_status: "completed",
      download_url: null,
      download_token: null,
    });
  });

  it.each([
    ["an error status", new Response("no", { status: 401 })],
    ["a page that isn't a transcript", new Response("<html>")],
  ])("marks %s as failed", async (_label, response) => {
    queue();
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(response));
    expect(await processPendingTranscripts()).toEqual({ completed: 0, failed: 1 });
    expect(mocks.upload).not.toHaveBeenCalled();
    expect(calls("update").at(-1)![1]).toMatchObject({ processing_status: "failed" });
  });

  it("never sends the token anywhere but Zoom", async () => {
    mocks.results.push(
      { data: [{ ...due, download_url: "https://zoom.us.example.com/x" }] },
      { data: [{ id: "row" }] },
    );
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    expect(await processPendingTranscripts()).toEqual({ completed: 0, failed: 1 });
    expect(fetch).not.toHaveBeenCalled();
  });
});

describe("purgeDeletedTranscripts", () => {
  it("removes the files and empties the rows", async () => {
    mocks.results.push({ data: [{ id: "row" }] });
    expect(await purgeDeletedTranscripts()).toBe(1);
    expect(mocks.remove).toHaveBeenCalledWith(["row.vtt"]);
    expect(calls("update")[0][1]).toMatchObject({ processing_status: "deleted" });
  });

  it("leaves the rows queued when the files can't be removed", async () => {
    mocks.results.push({ data: [{ id: "row" }] });
    mocks.remove.mockResolvedValue({ error: new Error("storage down") });
    await expect(purgeDeletedTranscripts()).rejects.toThrow("storage down");
    expect(calls("update")).toHaveLength(0);
  });
});
