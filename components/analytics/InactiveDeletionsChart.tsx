"use client";
import { useChartText } from "./useChartText";
import { useLocale, useTranslations } from "next-intl";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Bar,
  CartesianGrid,
  ComposedChart,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Info } from "lucide-react";
import toast from "react-hot-toast";
import {
  getWeeklyInactiveDeletions,
  type InactiveDeletionStats,
} from "@/lib/actions/analytics/inactiveDeletions";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

// Recharts needs literal colors; these mirror tailwind.config.ts.
const BAR_COLOR = "#0E5B94"; // connect-me-blue-3
const TREND_COLOR = "#6AB2D7"; // connect-me-blue-2

const linearTrend = (values: number[]): number[] => {
  const n = values.length;
  if (n < 2) return values;
  const sumX = (n * (n - 1)) / 2;
  const sumY = values.reduce((a, b) => a + b, 0);
  const sumXY = values.reduce((acc, y, i) => acc + i * y, 0);
  const sumXX = values.reduce((acc, _, i) => acc + i * i, 0);
  const denom = n * sumXX - sumX * sumX;
  if (denom === 0) return values;
  const slope = (n * sumXY - sumX * sumY) / denom;
  const intercept = (sumY - slope * sumX) / n;
  return values.map((_, i) => Math.max(0, slope * i + intercept));
};

const formatWeek = (iso: string, long = false, locale = "en-US") => {
  const d = new Date(`${iso}T00:00:00`);
  return d.toLocaleDateString(locale, {
    month: "short",
    day: "numeric",
    ...(long ? { year: "numeric" } : {}),
  });
};

export default function InactiveDeletionsChart() {
  const tr = useChartText();
  const locale = useLocale();
  const t = useTranslations("adminOps.chartUi");
  const [stats, setStats] = useState<InactiveDeletionStats | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);

  const [rangeStart, setRangeStart] = useState("");
  const [rangeEnd, setRangeEnd] = useState("");
  const [showTrendline, setShowTrendline] = useState(false);
  const [showTable, setShowTable] = useState(false);

  const latestRequestIdRef = useRef(0);
  const rangeInitializedRef = useRef(false);

  const fetchStats = useCallback(
    async (isManualRefresh = false) => {
      const requestId = ++latestRequestIdRef.current;
      if (isManualRefresh) setIsRefreshing(true);
      else setIsLoading(true);

      try {
        const res = await getWeeklyInactiveDeletions();
        if (requestId !== latestRequestIdRef.current) return;
        if (res.error || !res.data) {
          throw new Error(res.error ?? "Failed to load inactive pairing deletions");
        }

        setStats(res.data);
        if (res.data.weeks.length && !rangeInitializedRef.current) {
          setRangeStart(res.data.weeks[0].weekStart);
          setRangeEnd(res.data.weeks[res.data.weeks.length - 1].weekStart);
          rangeInitializedRef.current = true;
        }
      } catch (error) {
        if (requestId !== latestRequestIdRef.current) return;
        console.error(error);
        toast.error(tr("Unable to load inactive pairing deletion stats"));
      } finally {
        if (requestId === latestRequestIdRef.current) {
          setIsLoading(false);
          setIsRefreshing(false);
        }
      }
    },
    [tr],
  );

  useEffect(() => {
    fetchStats();
  }, [fetchStats]);

  const filtered = useMemo(() => {
    const weeks = stats?.weeks ?? [];
    return weeks.filter((w) => {
      if (rangeStart && w.weekStart < rangeStart) return false;
      if (rangeEnd && w.weekStart > rangeEnd) return false;
      return true;
    });
  }, [stats, rangeStart, rangeEnd]);

  const rangeTotal = useMemo(() => filtered.reduce((sum, w) => sum + w.count, 0), [filtered]);

  const weeklyAvg = useMemo(() => {
    if (!filtered.length) return "0.0";
    return (rangeTotal / filtered.length).toFixed(1);
  }, [filtered.length, rangeTotal]);

  const chartData = useMemo(() => {
    const values = filtered.map((w) => w.count);
    const trend = showTrendline && values.length >= 2 ? linearTrend(values) : null;
    return filtered.map((w, i) => ({
      ...w,
      label: formatWeek(w.weekStart, false, locale),
      trend: trend ? Number(trend[i].toFixed(2)) : undefined,
    }));
  }, [filtered, showTrendline, locale]);

  const resetRange = () => {
    if (!stats?.weeks.length) return;
    setRangeStart(stats.weeks[0].weekStart);
    setRangeEnd(stats.weeks[stats.weeks.length - 1].weekStart);
  };

  if (isLoading) {
    return (
      <div className="text-sm text-muted-foreground">{tr("Loading inactive pairing stats...")}</div>
    );
  }

  if (!stats) {
    return <div className="text-sm text-muted-foreground">{tr("No data available")}</div>;
  }

  const renderTooltip = ({ active, payload }: any) => {
    if (!active || !payload?.length) return null;
    const row = payload[0].payload as { weekStart: string; count: number };
    return (
      <div className="rounded-md border border-border bg-background px-3 py-2 text-xs shadow">
        <div className="font-medium text-foreground">
          {tr("Week of")} {formatWeek(row.weekStart, true, locale)}
        </div>
        <div className="text-connect-me-gray-2">
          {row.count} {row.count === 1 ? "pairing" : "pairings"} deleted
        </div>
      </div>
    );
  };

  return (
    <div>
      <div className="flex items-center justify-end gap-3 mb-3">
        <Popover>
          <PopoverTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="h-7 w-7 text-connect-me-gray-1 hover:text-connect-me-gray-2"
              aria-label={tr("Inactive pairing deletion tracking info")}
            >
              <Info className="h-4 w-4" />
            </Button>
          </PopoverTrigger>
          <PopoverContent align="end" className="w-80 p-4 text-xs text-connect-me-gray-2 space-y-2">
            <p className="font-medium text-foreground">{tr("Inactive Pairing Deletions")}</p>
            <p>
              {tr(
                "Tracks pairings removed by the nightly cleanup job after 4 consecutive weeks without a Session Exit Form, grouped by Monday-start week (Eastern Time).",
              )}
            </p>
            <p>
              Counts come from the deactivation notices emailed to tutors (not the earlier warning
              emails), so a notice that failed to send isn&rsquo;t counted. History starts when
              email logging began in September 2026.
            </p>
          </PopoverContent>
        </Popover>

        <Button
          type="button"
          variant="link"
          size="sm"
          onClick={() => fetchStats(true)}
          disabled={isRefreshing}
          className="h-auto p-0 text-xs text-connect-me-blue-3"
        >
          {isRefreshing ? t("refreshing") : t("refresh")}
        </Button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-4">
        <div className="rounded-lg bg-muted px-4 py-3">
          <p className="text-xs text-connect-me-gray-2">{tr("Deleted this week")}</p>
          <p className="text-2xl font-semibold tabular-nums text-connect-me-blue-3">
            {stats.thisWeekCount.toLocaleString()}
          </p>
          <p className="text-xs text-connect-me-gray-1">{tr("pairings removed")}</p>
        </div>

        <div className="rounded-lg bg-muted px-4 py-3">
          <p className="text-xs text-connect-me-gray-2">{tr("Deleted last week")}</p>
          <p className="text-2xl font-semibold tabular-nums text-foreground">
            {stats.lastWeekCount.toLocaleString()}
          </p>
          <p className="text-xs text-connect-me-gray-1">{tr("pairings removed")}</p>
        </div>

        <div className="rounded-lg bg-muted px-4 py-3">
          <p className="text-xs text-connect-me-gray-2">{tr("Total in range")}</p>
          <p className="text-2xl font-semibold tabular-nums text-foreground">
            {rangeTotal.toLocaleString()}
          </p>
          <p className="text-xs text-connect-me-gray-1">
            {weeklyAvg}/week avg across {filtered.length} {filtered.length === 1 ? "week" : "weeks"}
          </p>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-4 mb-4 text-sm">
        <label className="flex items-center gap-2">
          <span className="text-connect-me-gray-2">{tr("From")}</span>
          <Input
            type="date"
            value={rangeStart}
            max={rangeEnd || undefined}
            onChange={(e) => setRangeStart(e.target.value)}
            className="h-8 w-auto text-sm"
          />
        </label>

        <label className="flex items-center gap-2">
          <span className="text-connect-me-gray-2">{tr("To")}</span>
          <Input
            type="date"
            value={rangeEnd}
            min={rangeStart || undefined}
            onChange={(e) => setRangeEnd(e.target.value)}
            className="h-8 w-auto text-sm"
          />
        </label>

        <Button
          type="button"
          variant="link"
          size="sm"
          onClick={resetRange}
          className="h-auto p-0 text-xs text-connect-me-blue-3"
        >
          {tr("Reset range")}
        </Button>

        <label className="flex items-center gap-2 ml-auto cursor-pointer">
          <Checkbox
            checked={showTrendline}
            onCheckedChange={(checked) => setShowTrendline(checked === true)}
          />
          <span className="text-connect-me-gray-2">{tr("Trendline")}</span>
        </label>

        <label className="flex items-center gap-2 cursor-pointer">
          <Checkbox
            checked={showTable}
            onCheckedChange={(checked) => setShowTable(checked === true)}
          />
          <span className="text-connect-me-gray-2">{tr("Show data table")}</span>
        </label>
      </div>

      {chartData.length === 0 ? (
        <div className="text-sm text-muted-foreground py-8 text-center">
          {tr("No weeks in the selected range.")}
        </div>
      ) : (
        <div style={{ width: "100%", height: 300 }}>
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={chartData} margin={{ top: 8, right: 16, bottom: 8, left: 8 }}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} />
              <XAxis
                dataKey="label"
                tick={{ fontSize: 11 }}
                interval="preserveStartEnd"
                angle={-45}
                textAnchor="end"
                height={56}
              />
              <YAxis
                tick={{ fontSize: 11 }}
                allowDecimals={false}
                label={{
                  value: "Pairings deleted",
                  angle: -90,
                  position: "insideLeft",
                  style: { fontSize: 11, fill: "hsl(var(--muted-foreground))" },
                }}
              />
              <Tooltip content={renderTooltip} cursor={{ fill: "hsl(var(--muted))" }} />
              <Bar dataKey="count" fill={BAR_COLOR} radius={[4, 4, 0, 0]} maxBarSize={28} />
              {showTrendline && (
                <Line
                  type="linear"
                  dataKey="trend"
                  stroke={TREND_COLOR}
                  strokeWidth={2}
                  strokeDasharray="6 4"
                  dot={false}
                  activeDot={false}
                  isAnimationActive={false}
                />
              )}
            </ComposedChart>
          </ResponsiveContainer>
        </div>
      )}

      {showTable && chartData.length > 0 && (
        <div className="mt-4 overflow-auto" style={{ maxHeight: 400 }}>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{tr("Week of")}</TableHead>
                <TableHead>{tr("Pairings deleted")}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {chartData.map((row) => (
                <TableRow key={row.weekStart}>
                  <TableCell>{formatWeek(row.weekStart, true, locale)}</TableCell>
                  <TableCell>{row.count.toLocaleString()}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </div>
  );
}
