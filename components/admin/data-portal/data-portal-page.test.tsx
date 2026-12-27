// @vitest-environment jsdom
import React from "react";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

const listDatasets = vi.hoisted(() => vi.fn());
vi.mock("@/lib/actions/data-portal/server.actions", () => ({
  getDataPortalOverview: vi.fn().mockResolvedValue({ ok: false, error: "No figures" }),
}));
vi.mock("@/lib/actions/data-portal/uploads.actions", () => ({
  importDataset: vi.fn(),
  listDatasets,
  previewDataset: vi.fn(),
}));
vi.mock("@/lib/supabase/client", () => ({ createClient: vi.fn() }));

const { DataPortalPage } = await import("./data-portal-page");

afterEach(cleanup);

it("shows the figures but not uploads", async () => {
  render(<DataPortalPage />);

  expect(await screen.findByText("No figures")).toBeTruthy();
  expect(screen.queryByText("Uploaded data")).toBeNull();
  expect(listDatasets).not.toHaveBeenCalled();
});
