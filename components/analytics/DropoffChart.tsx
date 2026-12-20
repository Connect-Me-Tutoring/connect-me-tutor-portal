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
import { z } from "zod";
import { supabase } from "@/lib/supabase/client";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  DropoffRole,
  DropoffRow,
  DropoffSummary,
  filterRows,
  formatMonth,
  formatPct,
  joinMonths,
  monthKey,
  pendingMonths,
  permanentlyLeft,
  shownDropped,
  summarize,
} from "@/lib/utils/dropoff";

type View = "count" | "rate";

// database.types.ts types this RPC's returns as non-nullable with role: string, since
// Postgres exposes no nullability for RETURNS TABLE columns. dropped/returned really are
// null until is_complete, so the real shape is enforced here, where the data arrives.
// .nullable() checks for null before coercing, so null stays null rather than becoming 0.
const DropoffResponseSchema = z.array(
  z.object({
    role: z.enum(["Tutor", "Student"]),
    month: z.string(),
    active: z.coerce.number(),
    dropped: z.coerce.number().nullable(),
    returned: z.coerce.number().nullable(),
    is_complete: z.boolean(),
  }),
);

const LEFT_COLOR = "#0E5B94"; // connect-me-blue-3
const RETURNED_COLOR = "#b4b2a9";
const HATCH_ID = "dropoff-too-recent";

const toggleClass = (on: boolean) =>
  `text-xs px-3 py-1 rounded border ${on ? "bg-gray-800 text-white border-gray-800" : "text-gray-600"}`;

const DropoffChart = () => {
  const tr = useChartText();
  const t = useTranslations("adminOps.dropoffInfo");
  const ui = useTranslations("adminOps.chartUi");
  const locale = useLocale();
  const [data, setData] = useState<DropoffRow[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);

  const [role, setRole] = useState<DropoffRole>("Tutor");
  const [view, setView] = useState<View>("count");
  const [includeReturned, setIncludeReturned] = useState(false);
  const [showTable, setShowTable] = useState(false);
  const [rangeStart, setRangeStart] = useState("");
  const [rangeEnd, setRangeEnd] = useState("");
  const [rangeError, setRangeError] = useState("");

  const latestRequestIdRef = useRef(0);
  // Default the range to the full span once, on the first load with data. Refresh
  // refetches through the same path and must not discard the admin's From/To pick.
  const rangeInitializedRef = useRef(false);

  const fetchStats = useCallback(
    async (isManualRefresh = false) => {
      const requestId = ++latestRequestIdRef.current;
      if (isManualRefresh) setIsRefreshing(true);
      else setIsLoading(true);
      try {
        const { data, error } = await supabase.rpc("get_dropoff_stats");
        if (requestId !== latestRequestIdRef.current) return;
        if (error) throw error;
        const parsed = DropoffResponseSchema.safeParse(data ?? []);
        if (!parsed.success) {
          // Shape changed under us: surface it rather than rendering NaN bars.
          console.error("Unexpected get_dropoff_stats payload", parsed.error.issues);
          toast.error(tr("Unable to load drop-off stats"));
          setData([]);
          return;
        }
        const rows: DropoffRow[] = parsed.data;
        setData(rows);
        if (rows.length && !rangeInitializedRef.current) {
          setRangeStart(
            monthKey(rows.reduce((a, r) => (r.month < a ? r.month : a), rows[0].month)),
          );
          setRangeEnd(monthKey(rows.reduce((a, r) => (r.month > a ? r.month : a), rows[0].month)));
          rangeInitializedRef.current = true;
        }
        setRangeError("");
      } catch (error) {
        if (requestId !== latestRequestIdRef.current) return;
        console.error(error);
        toast.error(tr("Unable to load drop-off stats"));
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

  const bounds = useMemo(() => {
    if (!data.length) return { min: "", max: "" };
    const keys = data.map((r) => monthKey(r.month)).sort();
    return { min: keys[0], max: keys[keys.length - 1] };
  }, [data]);

  const setRange = (start: string, end: string) => {
    if (!start || !end) return setRangeError(tr("Pick both a start and end month."));
    if (start > end) return setRangeError(tr("The start month needs to be before the end month."));
    setRangeError("");
    setRangeStart(start);
    setRangeEnd(end);
  };

  const rows = useMemo(
    () => filterRows(data, role, rangeStart, rangeEnd),
    [data, role, rangeStart, rangeEnd],
  );
  const summary = useMemo(() => summarize(rows, includeReturned), [rows, includeReturned]);
  const pending = useMemo(() => pendingMonths(rows), [rows]);

  // Striped placeholder for months that are too recent: a quarter of the
  // tallest known bar, so it reads as "something goes here" without implying a value.
  const placeholder = useMemo(() => {
    const known = rows.map((r) => shownDropped(r, includeReturned) ?? 0);
    return Math.max(4, Math.round((known.length ? Math.max(...known) : 10) * 0.25));
  }, [rows, includeReturned]);

  const chartData = useMemo(
    () =>
      rows.map((r) => {
        const left = permanentlyLeft(r);
        return {
          ...r,
          label: formatMonth(r.month, false, locale),
          left,
          returnedShown: includeReturned ? r.returned : null,
          pending: r.is_complete ? null : placeholder,
          leftRate: left === null ? null : Number(((100 * left) / r.active).toFixed(1)),
          allRate: r.dropped === null ? null : Number(((100 * r.dropped) / r.active).toFixed(1)),
        };
      }),
    [rows, includeReturned, placeholder, locale],
  );

  if (isLoading) return <div>{tr("Loading drop-off stats...")}</div>;
  if (!data.length) return <div>{tr("No data available")}</div>;

  const who = role === "Tutor" ? "tutors" : "students";
  const people = role === "Tutor" ? t("tutors") : t("students");

  const tiles: { label: string; value: string; hint: string }[] = summary.completeMonths.length
    ? [
        {
          label: includeReturned ? t("avgReturned") : t("avg"),
          value: formatPct(summary.rate),
          hint: t("activeHint", { who: people }),
        },
        {
          label: includeReturned ? t("leftTitle") : tr("Permanently left"),
          value: summary.shown.toLocaleString(),
          hint: t("rangeHint", { who: people, months: summary.completeMonths.length }),
        },
        ...(includeReturned
          ? [
              {
                label: tr("Returned"),
                value: summary.dropped
                  ? `${Math.round((100 * summary.returned) / summary.dropped)}%`
                  : "0%",
                hint: t("returnedHint", {
                  returned: summary.returned.toLocaleString(),
                  dropped: summary.dropped.toLocaleString(),
                }),
              },
            ]
          : []),
      ]
    : [];

  const renderTooltip = ({ active, payload }: any) => {
    if (!active || !payload?.length) return null;
    const row = payload[0].payload as DropoffRow & { leftRate: number; allRate: number };
    const left = permanentlyLeft(row);
    return (
      <div className="rounded border bg-white px-3 py-2 text-xs shadow">
        <div className="font-medium">
          {formatMonth(row.month, true, locale)}:{" "}
          {t("activeCount", { count: row.active.toLocaleString(locale), who: people })}
        </div>
        {!row.is_complete ? (
          <div className="text-gray-500">{tr("Too recent to know yet")}</div>
        ) : view === "count" ? (
          <>
            <div className="text-gray-600">
              {tr("Permanently left:")} {left}
            </div>
            {includeReturned && (
              <div className="text-gray-600">
                {tr("Returned:")} {row.returned}
              </div>
            )}
          </>
        ) : (
          <>
            <div className="text-gray-600">
              {tr("Permanently left:")} {row.leftRate}%
            </div>
            {includeReturned && (
              <div className="text-gray-600">
                {tr("Including returned:")} {row.allRate}%
              </div>
            )}
          </>
        )}
      </div>
    );
  };

  return (
    <div>
      <div className="flex items-center justify-end gap-4 mb-3">
        <InfoDialog
          who={who}
          summary={summary}
          includeReturned={includeReturned}
          rangeLabel={
            summary.completeMonths.length
              ? ui("range", {
                  start: formatMonth(summary.completeMonths[0].month, true, locale),
                  end: formatMonth(
                    summary.completeMonths[summary.completeMonths.length - 1].month,
                    true,
                    locale,
                  ),
                })
              : ""
          }
        />
        <button
          onClick={() => fetchStats(true)}
          disabled={isRefreshing}
          className="text-xs text-blue-600 hover:underline disabled:opacity-50"
        >
          {isRefreshing ? ui("refreshing") : ui("refresh")}
        </button>
      </div>

      <div className="flex flex-wrap items-center gap-4 mb-3">
        <div className="flex items-center gap-1" role="group" aria-label={tr("Show")}>
          <button onClick={() => setRole("Tutor")} className={toggleClass(role === "Tutor")}>
            {tr("Tutors")}
          </button>
          <button onClick={() => setRole("Student")} className={toggleClass(role === "Student")}>
            {tr("Students")}
          </button>
        </div>
        <div className="flex items-center gap-1" role="group" aria-label={tr("Measure")}>
          <button onClick={() => setView("count")} className={toggleClass(view === "count")}>
            {tr("Count")}
          </button>
          <button onClick={() => setView("rate")} className={toggleClass(view === "rate")}>
            {tr("Rate")}
          </button>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-4 mb-2 text-sm">
        <label className="flex items-center gap-2">
          <span className="text-gray-500">{tr("From")}</span>
          <input
            type="month"
            value={rangeStart}
            min={bounds.min}
            max={bounds.max}
            onChange={(e) => setRange(e.target.value, rangeEnd)}
            className="border rounded px-2 py-1 text-sm"
          />
        </label>
        <label className="flex items-center gap-2">
          <span className="text-gray-500">{tr("To")}</span>
          <input
            type="month"
            value={rangeEnd}
            min={bounds.min}
            max={bounds.max}
            onChange={(e) => setRange(rangeStart, e.target.value)}
            className="border rounded px-2 py-1 text-sm"
          />
        </label>
        <button
          onClick={() => setRange(bounds.min, bounds.max)}
          className="text-xs text-blue-600 hover:underline"
        >
          {tr("Reset range")}
        </button>

        <label className="flex items-center gap-2 ml-auto">
          <input
            type="checkbox"
            checked={includeReturned}
            onChange={(e) => setIncludeReturned(e.target.checked)}
          />
          <span className="text-gray-600">{tr("Include people who returned")}</span>
        </label>
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={showTable}
            onChange={(e) => setShowTable(e.target.checked)}
          />
          <span className="text-gray-600">{tr("Show data table")}</span>
        </label>
      </div>
      {rangeError && (
        <p className="text-xs text-red-600 mb-2" role="alert">
          {rangeError}
        </p>
      )}

      {tiles.length ? (
        <div
          className={`grid grid-cols-1 gap-3 mt-3 ${tiles.length === 3 ? "sm:grid-cols-3" : "sm:grid-cols-2"}`}
        >
          {tiles.map((t) => (
            <div key={t.label} className="rounded-lg bg-gray-100 px-4 py-3">
              <p className="text-xs text-gray-500">{t.label}</p>
              <p className="text-2xl font-semibold tabular-nums">{t.value}</p>
              <p className="text-xs text-gray-500">{t.hint}</p>
            </div>
          ))}
        </div>
      ) : (
        <div className="rounded-lg bg-gray-100 px-4 py-3 mt-3 text-sm text-gray-600">
          {tr(
            "No complete months in this range. Pick a range that includes a month that ended at least 6 weeks ago.",
          )}
        </div>
      )}
      {pending.length > 0 && (
        <p className="text-xs text-gray-500 mt-3">
          {joinMonths(pending)} {pending.length > 1 ? "are" : "is"} too recent to know yet and{" "}
          {pending.length > 1 ? "aren't" : "isn't"} included in these numbers.
        </p>
      )}

      <Legend
        view={view}
        includeReturned={includeReturned}
        hasPending={pending.length > 0}
        who={who}
      />

      {chartData.length === 0 ? (
        <div className="text-sm text-gray-500 py-8 text-center">
          {tr("No months with completed sessions in the selected range.")}
        </div>
      ) : (
        <div style={{ width: "100%", height: 320 }}>
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={chartData} margin={{ top: 8, right: 16, bottom: 8, left: 8 }}>
              <defs>
                <pattern
                  id={HATCH_ID}
                  width="6"
                  height="6"
                  patternUnits="userSpaceOnUse"
                  patternTransform="rotate(45)"
                >
                  <line x1="0" y1="0" x2="0" y2="6" stroke={RETURNED_COLOR} strokeWidth="2" />
                </pattern>
              </defs>
              <CartesianGrid strokeDasharray="3 3" vertical={false} />
              <XAxis
                dataKey="label"
                tick={{ fontSize: 11 }}
                interval={0}
                angle={-45}
                textAnchor="end"
                height={56}
              />
              <YAxis
                tick={{ fontSize: 11 }}
                allowDecimals={false}
                tickFormatter={(v) => (view === "rate" ? `${v}%` : v.toLocaleString())}
                label={{
                  value: view === "rate" ? t("activePercent", { who: people }) : people,
                  angle: -90,
                  position: "insideLeft",
                  style: { fontSize: 11, fill: "#6b7280" },
                }}
              />
              <Tooltip content={renderTooltip} cursor={{ fill: "rgba(0,0,0,0.04)" }} />
              {/* No fragments here: with React 19, recharts 2.x can't see inside
                  <>...</> (react-is 18 isFragment is false) and silently drops the
                  series. Each series gets its own condition instead. */}
              {view === "count" && (
                <Bar
                  dataKey="left"
                  stackId="d"
                  fill={LEFT_COLOR}
                  maxBarSize={28}
                  radius={includeReturned ? [0, 0, 0, 0] : [4, 4, 0, 0]}
                />
              )}
              {view === "count" && includeReturned && (
                <Bar
                  dataKey="returnedShown"
                  stackId="d"
                  fill={RETURNED_COLOR}
                  maxBarSize={28}
                  radius={[4, 4, 0, 0]}
                />
              )}
              {view === "count" && (
                <Bar dataKey="pending" stackId="d" fill={`url(#${HATCH_ID})`} maxBarSize={28} />
              )}
              {view === "rate" && (
                <Line
                  type="monotone"
                  dataKey="leftRate"
                  stroke={LEFT_COLOR}
                  strokeWidth={2}
                  dot={{ r: 3 }}
                  connectNulls={false}
                />
              )}
              {view === "rate" && includeReturned && (
                <Line
                  type="monotone"
                  dataKey="allRate"
                  stroke="#6b7280"
                  strokeWidth={2}
                  strokeDasharray="5 4"
                  dot={false}
                  connectNulls={false}
                />
              )}
            </ComposedChart>
          </ResponsiveContainer>
        </div>
      )}

      {showTable && chartData.length > 0 && (
        <div className="mt-4 overflow-auto" style={{ maxHeight: 400 }}>
          <table className="w-full text-sm border-collapse">
            <thead>
              <tr className="text-left text-gray-500 border-b">
                <th className="py-2 pr-4 font-medium">{tr("Month")}</th>
                <th className="py-2 pr-4 font-medium">{tr("Permanently left")}</th>
                {includeReturned && <th className="py-2 pr-4 font-medium">{tr("Returned")}</th>}
                <th className="py-2 font-medium">{tr("Drop-off rate")}</th>
              </tr>
            </thead>
            <tbody>
              {chartData.map((d) => (
                <tr key={d.month} className="border-b last:border-0">
                  <td className="py-2 pr-4">{formatMonth(d.month, true, locale)}</td>
                  {d.is_complete ? (
                    <>
                      <td className="py-2 pr-4">{d.left?.toLocaleString()}</td>
                      {includeReturned && (
                        <td className="py-2 pr-4">{d.returned?.toLocaleString()}</td>
                      )}
                      <td className="py-2">
                        {formatPct((100 * (shownDropped(d, includeReturned) ?? 0)) / d.active)}
                      </td>
                    </>
                  ) : (
                    <>
                      <td className="py-2 pr-4 text-gray-400">—</td>
                      {includeReturned && <td className="py-2 pr-4 text-gray-400">—</td>}
                      <td className="py-2 text-gray-400">{tr("Too recent")}</td>
                    </>
                  )}
                </tr>
              ))}
            </tbody>
            {summary.completeMonths.length > 0 && (
              <tfoot>
                <tr className="border-t font-semibold">
                  <td className="py-2 pr-4">
                    Total ({summary.completeMonths.length} complete month
                    {summary.completeMonths.length > 1 ? "s" : ""})
                  </td>
                  <td className="py-2 pr-4">{summary.permanentlyLeft.toLocaleString()}</td>
                  {includeReturned && (
                    <td className="py-2 pr-4">{summary.returned.toLocaleString()}</td>
                  )}
                  <td className="py-2">{formatPct(summary.rate)}</td>
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      )}

      <p className="text-xs text-gray-500 mt-4">
        Excludes test and dummy accounts, and sessions whose person was deleted. See &ldquo;How this
        is calculated&rdquo; for details.
      </p>
    </div>
  );
};

const Legend = ({
  view,
  includeReturned,
  hasPending,
  who,
}: {
  view: View;
  includeReturned: boolean;
  hasPending: boolean;
  who: string;
}) => {
  const tr = useChartText();
  const t = useTranslations("adminOps.dropoffInfo");
  const people = who === "tutors" ? t("tutors") : t("students");
  return (
    <div className="flex flex-wrap gap-4 text-xs text-gray-600 mt-4 mb-1">
      {view === "count" ? (
        <>
          <LegendItem
            swatch={
              <span
                className="inline-block h-2.5 w-2.5 rounded-sm"
                style={{ background: LEFT_COLOR }}
              />
            }
          >
            {tr("Permanently left")}
          </LegendItem>
          {includeReturned && (
            <LegendItem
              swatch={
                <span
                  className="inline-block h-2.5 w-2.5 rounded-sm"
                  style={{ background: RETURNED_COLOR }}
                />
              }
            >
              {tr("Returned")}
            </LegendItem>
          )}
          {hasPending && (
            <LegendItem
              swatch={
                <span
                  className="inline-block h-2.5 w-2.5 rounded-sm border"
                  style={{
                    borderColor: RETURNED_COLOR,
                    background: `repeating-linear-gradient(135deg, ${RETURNED_COLOR} 0 2px, transparent 2px 5px)`,
                  }}
                />
              }
            >
              {tr("Too recent to know")}
            </LegendItem>
          )}
        </>
      ) : (
        <>
          <LegendItem
            swatch={
              <span className="inline-block w-4 border-t-2" style={{ borderColor: LEFT_COLOR }} />
            }
          >
            {t("activePercent", { who: people })}
          </LegendItem>
          {includeReturned && (
            <LegendItem
              swatch={
                <span className="inline-block w-4 border-t-2 border-dashed border-gray-500" />
              }
            >
              {tr("Including returned")}
            </LegendItem>
          )}
        </>
      )}
    </div>
  );
};

const LegendItem = ({
  swatch,
  children,
}: {
  swatch: React.ReactNode;
  children: React.ReactNode;
}) => (
  <span className="inline-flex items-center gap-1.5">
    {swatch}
    {children}
  </span>
);

const InfoDialog = ({
  who,
  summary,
  includeReturned,
  rangeLabel,
}: {
  who: string;
  summary: DropoffSummary;
  includeReturned: boolean;
  rangeLabel: string;
}) => {
  const t = useTranslations("adminOps.dropoffInfo");
  const people = who === "tutors" ? t("tutors") : t("students");
  const n = summary.completeMonths.length;
  const bold = { b: (chunks: React.ReactNode) => <b>{chunks}</b> };
  return (
    <Dialog>
      <DialogTrigger asChild>
        <button className="inline-flex items-center gap-1.5 rounded border px-2.5 py-1 text-xs text-gray-600 hover:bg-gray-50">
          <Info className="h-3.5 w-3.5" aria-hidden="true" /> {t("trigger")}
        </button>
      </DialogTrigger>
      <DialogContent className="max-w-2xl max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{t("title")}</DialogTitle>
          <DialogDescription>{t("description")}</DialogDescription>
        </DialogHeader>
        <div className="space-y-5 text-sm text-gray-600">
          <section>
            <h4 className="font-semibold text-gray-900 mb-1">{t("countsTitle")}</h4>
            <p>{t.rich("countsBody", bold)}</p>
            <div className="my-2 flex items-center gap-2 text-xs text-gray-500">
              <span className="h-2.5 w-2.5 rounded-full" style={{ background: LEFT_COLOR }} />
              {t("nov")}
              <span className="relative flex-1 border-t-2 border-dashed border-gray-300 text-center">
                <span className="relative -top-2.5 bg-white px-1.5">{t("gap")}</span>
              </span>
              {t("feb")}
              <span className="h-2.5 w-2.5 rounded-full" style={{ background: LEFT_COLOR }} />
            </div>
            <p>{t.rich("example", bold)}</p>
          </section>
          <section>
            <h4 className="font-semibold text-gray-900 mb-1">{t("returnedTitle")}</h4>
            <ul className="list-disc pl-5 space-y-1">
              <li>{t.rich("left", bold)}</li>
              <li>{t.rich("returned", bold)}</li>
            </ul>
            <p className="mt-1">{t("multiple")}</p>
          </section>
          <section>
            <h4 className="font-semibold text-gray-900 mb-1">{t("recentTitle")}</h4>
            <p>{t("recent")}</p>
          </section>
          <section>
            <h4 className="font-semibold text-gray-900 mb-1">{t("numbers")}</h4>
            {n === 0 ? (
              <p>{t("empty")}</p>
            ) : (
              <div className="space-y-3">
                <Metric title={includeReturned ? t("avgReturned") : t("avg")}>
                  <p>{t.rich("avgBody", { ...bold, who: people })}</p>
                  <Formula
                    text={t("avgFormula", { who: people })}
                    example={t("now", {
                      example: `${summary.shown.toLocaleString()} ÷ ${summary.active.toLocaleString()} = ${formatPct(summary.rate)} (${rangeLabel})`,
                    })}
                  />
                  <p>{t("averageNote")}</p>
                </Metric>
                <Metric title={includeReturned ? t("leftTitle") : t("left")}>
                  <p>{t("leftBody", { who: people })}</p>
                  <Formula
                    text={t("sum")}
                    example={t("sumExample", { count: summary.shown.toLocaleString(), months: n })}
                  />
                </Metric>
                {includeReturned && (
                  <Metric title={t("returnedTitle")}>
                    <p>{t("returnedBody")}</p>
                    <Formula
                      text={t("returnedFormula")}
                      example={t("now", {
                        example: `${summary.returned.toLocaleString()} ÷ ${summary.dropped.toLocaleString()} = ${summary.dropped ? Math.round((100 * summary.returned) / summary.dropped) : 0}%`,
                      })}
                    />
                  </Metric>
                )}
                <Metric title={t("chart")}>
                  <p>{t("chartBody", { who: people })}</p>
                </Metric>
              </div>
            )}
          </section>
          <section>
            <h4 className="font-semibold text-gray-900 mb-1">{t("excluded")}</h4>
            <ul className="list-disc pl-5 space-y-1">
              <li>{t("accounts")}</li>
              <li>{t("deleted")}</li>
              <li>{t("reason")}</li>
            </ul>
          </section>
        </div>
      </DialogContent>
    </Dialog>
  );
};

const Metric = ({ title, children }: { title: string; children: React.ReactNode }) => (
  <div className="border-t pt-3 space-y-1">
    <p className="font-semibold text-gray-900">{title}</p>
    {children}
  </div>
);

const Formula = ({ text, example }: { text: string; example: string }) => (
  <div className="rounded-md bg-gray-100 px-3 py-2 text-xs text-gray-900">
    {text}
    <span className="block text-gray-500 mt-0.5">{example}</span>
  </div>
);

export default DropoffChart;
