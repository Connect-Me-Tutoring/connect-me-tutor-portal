// @vitest-environment jsdom
import React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type OverviewState, DataPortalOverview } from "./data-portal-overview";

const fetchMock = vi.fn();
const READY: OverviewState = {
  status: "ready",
  sections: [],
  generatedAt: "2026-12-26T00:00:00Z",
};

const page = (state: OverviewState) => (
  <DataPortalOverview
    state={state}
    dateRange="last-90-days"
    onDateRangeChange={vi.fn()}
    onReload={vi.fn()}
  />
);

const box = () => screen.getByLabelText<HTMLTextAreaElement>("Question");

function ask(question: string) {
  fireEvent.change(box(), { target: { value: question } });
  fireEvent.click(screen.getByRole("button", { name: "Ask" }));
}

const sent = (call: number) => JSON.parse(fetchMock.mock.calls[call][1].body).messages;

describe("DataPortalChat", () => {
  beforeEach(() => {
    vi.stubGlobal("fetch", fetchMock);
    Element.prototype.scrollIntoView = vi.fn();
  });

  afterEach(() => {
    cleanup();
    fetchMock.mockReset();
    vi.unstubAllGlobals();
  });

  it("keeps the conversation while the overview reloads or fails", async () => {
    fetchMock.mockResolvedValue(new Response("Writing has no tutors."));
    const { rerender } = render(page(READY));
    ask("Which subjects?");
    await screen.findByText("Writing has no tutors.");

    rerender(page({ status: "loading" }));
    expect(screen.getByText("Writing has no tutors.")).toBeTruthy();
    rerender(page({ status: "error", message: "No luck." }));
    expect(screen.getByText("Writing has no tutors.")).toBeTruthy();
    rerender(page(READY));
    expect(screen.getByText("Writing has no tutors.")).toBeTruthy();
  });

  it("cancels an unfinished answer when the page is left, but not on a reload", () => {
    fetchMock.mockReturnValue(new Promise(() => {}));
    const { rerender, unmount } = render(page(READY));
    ask("Which subjects?");
    const { signal } = fetchMock.mock.calls[0][1];

    rerender(page({ status: "loading" }));
    expect(signal.aborted).toBe(false);
    unmount();
    expect(signal.aborted).toBe(true);
  });

  it("puts a failed question back in the box and out of the history", async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ error: "Try later." }, { status: 503 }));
    fetchMock.mockResolvedValueOnce(new Response("An answer."));
    render(page(READY));
    ask("First?");
    await screen.findByText("Try later.");
    expect(box().value).toBe("First?");

    ask("Second?");
    await screen.findByText("An answer.");
    expect(sent(1)).toEqual([{ role: "user", content: "Second?" }]);
  });

  it("leaves out an earlier answer too long for the route", async () => {
    fetchMock.mockResolvedValueOnce(new Response("x".repeat(16_001)));
    fetchMock.mockResolvedValueOnce(new Response("Short."));
    render(page(READY));
    ask("First?");
    await waitFor(() => expect(box().disabled).toBe(false));
    ask("Second?");
    await screen.findByText("Short.");
    expect(sent(1)).toEqual([{ role: "user", content: "Second?" }]);
  });
});
