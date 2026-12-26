"use client";

import { AlertCircle, Loader2, RotateCw } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { DATE_RANGE_OPTIONS, type OverviewSection } from "@/lib/data-portal/overview";
import { AnalysisResults } from "./analysis-results";
import { DataPortalChat } from "./data-portal-chat";

/**
 * The Data Portal page body: every analysis, loaded at once, one card each.
 * Presentational — `data-portal-page.tsx` owns the data and loading.
 *
 * Each section renders its numbers, then its limitations. The limitations
 * are not decoration: they are what the numbers can and cannot support, and
 * a caveat an admin cannot see is a caveat nobody acts on.
 */

export type OverviewState =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; generatedAt: string; sections: OverviewSection[] };

type DataPortalOverviewProps = {
  state: OverviewState;
  dateRange: string;
  onDateRangeChange: (value: string) => void;
  onReload: () => void;
};

function SectionCard({ section }: { section: OverviewSection }) {
  return (
    <Card role="region" aria-labelledby={`dp-section-${section.id}`}>
      <CardHeader>
        <CardTitle id={`dp-section-${section.id}`} className="text-lg">
          {section.title}
        </CardTitle>
        <CardDescription>{section.sourceRows.toLocaleString()} records read</CardDescription>
      </CardHeader>
      <CardContent className="space-y-6">
        {section.results.length > 0 ? (
          <AnalysisResults results={section.results} />
        ) : (
          <p className="py-8 text-center text-sm text-muted-foreground">
            {section.emptyNote ?? "Nothing to report in this window."}
          </p>
        )}

        <ul className="list-disc space-y-1 border-t pl-4 pt-4 text-xs text-muted-foreground">
          {section.limitations.map((limitation, index) => (
            <li key={index}>{limitation}</li>
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}

export function DataPortalOverview({
  state,
  dateRange,
  onDateRangeChange,
  onReload,
}: DataPortalOverviewProps) {
  const loading = state.status === "loading";

  return (
    <>
      <div className="flex flex-wrap items-center gap-3">
        <Select value={dateRange} onValueChange={onDateRangeChange}>
          <SelectTrigger className="h-9 w-44" aria-label="Date range">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {DATE_RANGE_OPTIONS.map((range) => (
              <SelectItem key={range.value} value={range.value}>
                {range.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        <Button variant="outline" size="sm" className="gap-2" onClick={onReload} disabled={loading}>
          {loading ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <RotateCw className="h-4 w-4" />
          )}
          Refresh
        </Button>

        {state.status === "ready" && (
          <span className="text-xs text-muted-foreground">
            Updated {new Date(state.generatedAt).toLocaleString()}
          </span>
        )}
      </div>

      {state.status === "loading" ? (
        <div className="grid grid-cols-1 items-start gap-6 xl:grid-cols-2" aria-busy="true">
          <span className="sr-only">Loading the overview</span>
          {[0, 1, 2, 3].map((index) => (
            <Card key={index}>
              <CardHeader>
                <Skeleton className="h-5 w-40" />
                <Skeleton className="h-4 w-28" />
              </CardHeader>
              <CardContent className="space-y-4">
                <Skeleton className="h-48 w-full" />
                <Skeleton className="h-3 w-3/4" />
              </CardContent>
            </Card>
          ))}
        </div>
      ) : state.status === "error" ? (
        <Alert variant="destructive">
          <AlertCircle className="h-4 w-4" />
          <AlertTitle>Overview unavailable</AlertTitle>
          <AlertDescription>
            <p>{state.message}</p>
            <Button variant="outline" size="sm" className="mt-3 text-foreground" onClick={onReload}>
              Try again
            </Button>
          </AlertDescription>
        </Alert>
      ) : (
        <div className="grid grid-cols-1 items-start gap-6 xl:grid-cols-2">
          {state.sections.map((section) => (
            <SectionCard key={section.id} section={section} />
          ))}
        </div>
      )}

      {/* Outside the branches above, so a refresh or a new range keeps the conversation. */}
      <DataPortalChat dateRange={dateRange} ready={state.status === "ready"} />

      <p className="text-xs text-muted-foreground">
        The figures above are read-only totals; no individual records from the portal&apos;s own
        tables are shown or retrievable.
      </p>
    </>
  );
}
