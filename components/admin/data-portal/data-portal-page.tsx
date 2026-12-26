"use client";

import { useEffect, useRef, useState } from "react";
import { Toaster } from "react-hot-toast";
import { getDataPortalOverview } from "@/lib/actions/data-portal/server.actions";
import { UPLOADS_VISIBLE } from "@/lib/data-portal/uploads";
import { DataPortalOverview, type OverviewState } from "./data-portal-overview";
import { DataPortalUploads } from "./data-portal-uploads";

/**
 * Client half of /dashboard/data-portal: loads everything on arrival — one
 * database call through the caller's own session against the admin-gated
 * overview function — and again on range change or refresh.
 */
export function DataPortalPage() {
  const [dateRange, setDateRange] = useState("last-90-days");
  const [state, setState] = useState<OverviewState>({ status: "loading" });
  const requestSerial = useRef(0);
  const started = useRef(false);

  const load = async (range: string) => {
    const serial = ++requestSerial.current;
    setState({ status: "loading" });

    let outcome: Awaited<ReturnType<typeof getDataPortalOverview>>;
    try {
      outcome = await getDataPortalOverview(range);
    } catch {
      // Transport or client failures reject instead of returning; they must
      // land in the error state rather than leave the skeleton up forever.
      outcome = { ok: false, error: "The overview could not be loaded. Try again in a moment." };
    }
    // A stale response (range changed mid-flight) must not overwrite the
    // newer request's state.
    if (serial !== requestSerial.current) return;

    setState(
      outcome.ok
        ? { status: "ready", generatedAt: outcome.generatedAt, sections: outcome.sections }
        : { status: "error", message: outcome.error },
    );
  };

  useEffect(() => {
    // Strict mode mounts effects twice in development; load once.
    if (started.current) return;
    started.current = true;
    void load("last-90-days");
  }, []);

  const handleRangeChange = (next: string) => {
    setDateRange(next);
    void load(next);
  };

  return (
    <div className="p-4 md:p-8">
      <Toaster />
      <h1 className="text-3xl font-bold">Data Portal</h1>
      <p className="mt-2 text-sm text-muted-foreground">
        Read-only totals from Connect Me&apos;s sessions, signups, subjects and tutors.
      </p>

      <div className="mt-6 space-y-6">
        <DataPortalOverview
          state={state}
          dateRange={dateRange}
          onDateRangeChange={handleRangeChange}
          onReload={() => void load(dateRange)}
        />

        {UPLOADS_VISIBLE && <DataPortalUploads />}
      </div>
    </div>
  );
}
