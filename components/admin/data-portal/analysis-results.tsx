"use client";

import { Fragment, type ReactNode } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import type {
  AnalysisResult,
  BreakdownResult,
  FunnelResult,
  MetricResult,
  SeriesResult,
} from "@/lib/data-portal/results";

/**
 * Renderers for the closed set of result shapes the data portal renders.
 *
 * The `never` case in `renderResult` is load-bearing: adding a shape to the
 * result union without a renderer here is a type error, so "render only known
 * structures" cannot be satisfied on one side and forgotten on the other.
 *
 * Nothing here interpolates HTML. Every value arrives as a React child and is
 * escaped, and every number has already been checked finite by the schema.
 */

/** How overview.ts marks a period that is only partly inside the range. */
const PARTIAL_SUFFIX = " (partial)";

const numberFormat = new Intl.NumberFormat("en-US", { maximumFractionDigits: 1 });

function formatValue(value: number, unit: string | null, signed = false): string {
  const sign = signed && value > 0 ? "+" : "";
  const formatted = `${sign}${numberFormat.format(value)}`;

  if (unit === "%") return `${formatted}%`;
  if (unit === "pp") return `${formatted} pp`;
  return unit ? `${formatted} ${unit}` : formatted;
}

function Figure({ label, children }: { label: string; children: ReactNode }) {
  return (
    <figure>
      <figcaption className="mb-3 text-sm font-medium">{label}</figcaption>
      {children}
    </figure>
  );
}

function Metric({ result }: { result: MetricResult }) {
  return (
    <div>
      <p className="text-sm text-muted-foreground">{result.label}</p>
      <p className="mt-1 text-2xl font-bold tabular-nums text-connect-me-blue-4">
        {formatValue(result.value, result.unit, result.delta !== null)}
      </p>
    </div>
  );
}

function SeriesTooltip({
  active,
  payload,
  unit,
}: {
  active?: boolean;
  payload?: { payload: SeriesResult["points"][number] }[];
  unit: string | null;
}) {
  if (!active || !payload?.length) return null;
  const point = payload[0].payload;
  return (
    <div className="rounded-md border bg-popover px-3 py-2 text-xs text-popover-foreground shadow-md">
      <p className="font-medium">{point.label}</p>
      <p className="text-muted-foreground">{formatValue(point.value, unit)}</p>
    </div>
  );
}

function Series({ result }: { result: SeriesResult }) {
  const percent = result.unit === "%";

  return (
    <Figure label={result.label}>
      <div className="h-56 text-muted-foreground" aria-hidden="true">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={result.points} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
            <CartesianGrid strokeDasharray="3 3" vertical={false} className="stroke-border" />
            <XAxis
              dataKey="label"
              tick={{ fontSize: 11, fill: "currentColor" }}
              tickFormatter={(label: string) => label.replace(PARTIAL_SUFFIX, "")}
              interval="preserveStartEnd"
              minTickGap={8}
            />
            <YAxis
              width={44}
              tick={{ fontSize: 11, fill: "currentColor" }}
              domain={percent ? [0, 100] : [0, "auto"]}
              tickFormatter={(value: number) => (percent ? `${value}%` : value.toLocaleString())}
              allowDecimals={false}
            />
            <Tooltip
              content={<SeriesTooltip unit={result.unit} />}
              cursor={{ className: "fill-muted" }}
            />
            <Bar dataKey="value" radius={[4, 4, 0, 0]} maxBarSize={40} isAnimationActive={false}>
              {result.points.map((point, index) => (
                <Cell
                  key={`${point.label}-${index}`}
                  className={
                    // A period only partly in range is not comparable with a full one.
                    point.label.endsWith(PARTIAL_SUFFIX)
                      ? "fill-connect-me-blue-1"
                      : "fill-connect-me-blue-3"
                  }
                />
              ))}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>

      {result.points.some((point) => point.label.endsWith(PARTIAL_SUFFIX)) && (
        <p className="mt-2 flex items-center gap-2 text-xs text-muted-foreground">
          <span aria-hidden="true" className="h-2.5 w-2.5 rounded-sm bg-connect-me-blue-1" />
          Only partly inside this range
        </p>
      )}

      {/* The chart is hidden from screen readers; this is the same data as text. */}
      <ul className="sr-only">
        {result.points.map((point, index) => (
          <li key={`${point.label}-${index}`}>
            {point.label}: {formatValue(point.value, result.unit)}
          </li>
        ))}
      </ul>
    </Figure>
  );
}

function Breakdown({ result }: { result: BreakdownResult }) {
  return (
    <Figure label={result.label}>
      <div className="max-h-80 overflow-y-auto rounded-md border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead scope="col">
                <span className="sr-only">Item</span>
              </TableHead>
              {result.columns.map((column) => (
                <TableHead scope="col" key={column} className="text-right">
                  {column}
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {result.rows.map((row, index) => (
              <TableRow key={`${row.label}-${index}`}>
                <TableHead scope="row" className="h-auto py-2 text-foreground">
                  {row.label}
                </TableHead>
                {row.values.map((value, valueIndex) => (
                  <TableCell
                    key={result.columns[valueIndex] ?? valueIndex}
                    className="py-2 text-right tabular-nums"
                  >
                    {value === null ? (
                      // Undefined, not zero. A ratio with no denominator has
                      // no value, and printing 0 would read as a measurement.
                      <span className="text-muted-foreground" title="No value for this row">
                        —<span className="sr-only">not applicable</span>
                      </span>
                    ) : (
                      numberFormat.format(value)
                    )}
                  </TableCell>
                ))}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </Figure>
  );
}

function Funnel({ result }: { result: FunnelResult }) {
  const entered = result.stages[0]?.count ?? 0;

  return (
    <Figure label={result.label}>
      <ol className="space-y-4">
        {result.stages.map((stage, index) => {
          const previous = index > 0 ? result.stages[index - 1].count : null;
          const lost = previous === null ? null : previous - stage.count;
          const lostShare = previous && previous > 0 && lost !== null ? lost / previous : null;

          return (
            <li key={`${stage.label}-${index}`}>
              <div className="flex items-baseline justify-between gap-4 text-sm">
                <span>{stage.label}</span>
                <span className="font-semibold tabular-nums">
                  {numberFormat.format(stage.count)}
                </span>
              </div>

              <div className="mt-2 h-2 rounded-full bg-muted" aria-hidden="true">
                <div
                  className="h-full rounded-full bg-connect-me-blue-3"
                  style={{ width: `${entered > 0 ? (stage.count / entered) * 100 : 0}%` }}
                />
              </div>

              {lost !== null && lostShare !== null ? (
                <p className="mt-1 text-xs text-muted-foreground">
                  {numberFormat.format(lost)} lost ({Math.round(lostShare * 100)}%)
                </p>
              ) : null}
            </li>
          );
        })}
      </ol>
    </Figure>
  );
}

function renderResult(result: AnalysisResult) {
  switch (result.kind) {
    case "metric":
      return <Metric result={result} />;
    case "series":
      return <Series result={result} />;
    case "breakdown":
      return <Breakdown result={result} />;
    case "funnel":
      return <Funnel result={result} />;
    default: {
      // Adding a result shape to the schema without a renderer fails here.
      const unhandled: never = result;
      return unhandled;
    }
  }
}

export function AnalysisResults({ results }: { results: AnalysisResult[] }) {
  if (results.length === 0) return null;

  const metrics = results.filter((result): result is MetricResult => result.kind === "metric");
  const figures = results.filter((result) => result.kind !== "metric");

  return (
    <div className="space-y-6">
      {metrics.length > 0 ? (
        <div className="flex flex-wrap gap-8">
          {metrics.map((result, index) => (
            <Metric result={result} key={`${result.label}-${index}`} />
          ))}
        </div>
      ) : null}

      {figures.map((result, index) => (
        <Fragment key={`${result.kind}-${index}`}>{renderResult(result)}</Fragment>
      ))}
    </div>
  );
}
