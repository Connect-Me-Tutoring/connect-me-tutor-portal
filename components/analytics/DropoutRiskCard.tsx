"use client";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import toast from "react-hot-toast";
import {
  getDropoutRiskStats,
  type DropoutRiskData,
  type RiskLevel,
  type RiskRole,
} from "@/lib/actions/analytics/dropoutRisk";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

const STUDENT_COLOR = "#0E5B94";
const TUTOR_COLOR = "#6AB2D7";

const toggleClass = (on: boolean) =>
  `text-xs px-3 py-1 rounded border ${
    on
      ? "bg-connect-me-blue-3 text-white border-connect-me-blue-3"
      : "text-connect-me-gray-2 border-border"
  }`;

const riskBadgeClass = (level: RiskLevel) =>
  level === "High"
    ? "bg-destructive/15 text-destructive border-destructive/30"
    : "bg-amber-500/15 text-amber-700 border-amber-500/30";

const DropoutRiskCard = () => {
  const [data, setData] = useState<DropoutRiskData | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);

  const [role, setRole] = useState<RiskRole>("Student");
  const [levelFilter, setLevelFilter] = useState<"All" | "High" | "Medium">("All");
  const [search, setSearch] = useState("");
  const [showAll, setShowAll] = useState(false);

  const latestRequestIdRef = useRef(0);

  const fetchStats = useCallback(async (isManualRefresh = false) => {
    const requestId = ++latestRequestIdRef.current;
    if (isManualRefresh) setIsRefreshing(true);
    else setIsLoading(true);
    try {
      const res = await getDropoutRiskStats();
      if (requestId !== latestRequestIdRef.current) return;
      if (res.error || !res.data) throw new Error(res.error ?? "Failed to load");
      setData(res.data);
    } catch (error) {
      if (requestId !== latestRequestIdRef.current) return;
      console.error(error);
      toast.error("Unable to load dropout risk stats");
    } finally {
      if (requestId === latestRequestIdRef.current) {
        setIsLoading(false);
        setIsRefreshing(false);
      }
    }
  }, []);

  useEffect(() => {
    fetchStats();
  }, [fetchStats]);

  const activeSummary = useMemo(() => {
    if (!data) return null;
    return role === "Student" ? data.students : data.tutors;
  }, [data, role]);

  const chartData = useMemo(() => {
    if (!data) return [];
    return [
      { tier: "High", Students: data.students.highCount, Tutors: data.tutors.highCount },
      { tier: "Medium", Students: data.students.mediumCount, Tutors: data.tutors.mediumCount },
      { tier: "Low", Students: data.students.lowCount, Tutors: data.tutors.lowCount },
    ];
  }, [data]);

  const filteredList = useMemo(() => {
    if (!activeSummary) return [];
    const q = search.trim().toLowerCase();
    return activeSummary.atRisk.filter((p) => {
      if (levelFilter !== "All" && p.level !== levelFilter) return false;
      if (q && !p.name.toLowerCase().includes(q) && !p.email.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [activeSummary, levelFilter, search]);

  if (isLoading) return <div>Loading dropout risk stats...</div>;
  if (!data || !activeSummary) return <div>No data available</div>;

  const who = role === "Student" ? "students" : "tutors";
  const pctAtRisk = activeSummary.totalActive
    ? Math.round(
        ((activeSummary.highCount + activeSummary.mediumCount) / activeSummary.totalActive) * 100,
      )
    : 0;

  const tiles = [
    {
      label: `High risk ${who}`,
      value: activeSummary.highCount.toLocaleString(),
      hint: "worth checking in",
    },
    {
      label: `Medium risk ${who}`,
      value: activeSummary.mediumCount.toLocaleString(),
      hint: "keep an eye on",
    },
    {
      label: "May drop off",
      value: `${pctAtRisk}%`,
      hint: `of ${activeSummary.totalActive.toLocaleString()} active ${who}`,
    },
  ];

  const visibleList = showAll ? filteredList : filteredList.slice(0, 15);

  const renderTooltip = ({ active, payload, label }: any) => {
    if (!active || !payload?.length) return null;
    return (
      <div className="rounded border border-border bg-background px-3 py-2 text-xs shadow">
        <div className="font-medium">{label}</div>
        {payload.map((entry: any) => (
          <div key={entry.name} className="text-connect-me-gray-2">
            {entry.name}: {entry.value}
          </div>
        ))}
      </div>
    );
  };

  return (
    <div>
      <div className="flex items-center justify-end gap-4 mb-3">
        <button
          type="button"
          onClick={() => fetchStats(true)}
          disabled={isRefreshing}
          className="text-xs text-connect-me-blue-3 hover:underline disabled:opacity-50"
        >
          {isRefreshing ? "Refreshing..." : "Refresh"}
        </button>
      </div>

      <div className="flex flex-wrap items-center gap-4 mb-3">
        <div className="flex items-center gap-1" role="group" aria-label="Show">
          <button
            type="button"
            onClick={() => setRole("Student")}
            className={toggleClass(role === "Student")}
          >
            Students ({data.students.totalActive})
          </button>
          <button
            type="button"
            onClick={() => setRole("Tutor")}
            className={toggleClass(role === "Tutor")}
          >
            Tutors ({data.tutors.totalActive})
          </button>
        </div>
        <div className="flex items-center gap-1" role="group" aria-label="Risk level">
          {(["All", "High", "Medium"] as const).map((lvl) => (
            <button
              key={lvl}
              type="button"
              onClick={() => setLevelFilter(lvl)}
              className={toggleClass(levelFilter === lvl)}
            >
              {lvl === "All" ? `All (${activeSummary.atRisk.length})` : lvl}
            </button>
          ))}
        </div>
        <Input
          type="search"
          placeholder="Search by name..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="h-7 w-full sm:w-56 text-xs ml-auto"
        />
      </div>

      <div className="grid grid-cols-1 gap-3 mt-3 mb-4 sm:grid-cols-3">
        {tiles.map((t) => (
          <div key={t.label} className="rounded-lg bg-muted px-4 py-3">
            <p className="text-xs text-connect-me-gray-2">{t.label}</p>
            <p className="text-2xl font-semibold tabular-nums">{t.value}</p>
            <p className="text-xs text-connect-me-gray-1">{t.hint}</p>
          </div>
        ))}
      </div>

      <div style={{ width: "100%", height: 240 }} className="mb-4">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={chartData} margin={{ top: 8, right: 16, bottom: 4, left: 0 }}>
            <CartesianGrid strokeDasharray="3 3" vertical={false} />
            <XAxis dataKey="tier" tick={{ fontSize: 11 }} />
            <YAxis tick={{ fontSize: 11 }} allowDecimals={false} />
            <Tooltip content={renderTooltip} cursor={{ fill: "rgba(0,0,0,0.04)" }} />
            <Legend wrapperStyle={{ fontSize: 12 }} />
            <Bar dataKey="Students" fill={STUDENT_COLOR} radius={[4, 4, 0, 0]} maxBarSize={36} />
            <Bar dataKey="Tutors" fill={TUTOR_COLOR} radius={[4, 4, 0, 0]} maxBarSize={36} />
          </BarChart>
        </ResponsiveContainer>
      </div>

      {visibleList.length === 0 ? (
        <div className="text-sm text-muted-foreground py-6 text-center">
          No {who} match the current filter.
        </div>
      ) : (
        <div className="overflow-auto" style={{ maxHeight: 360 }}>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{role}</TableHead>
                <TableHead>Risk</TableHead>
                <TableHead>Last session</TableHead>
                <TableHead>Why</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {visibleList.map((person) => (
                <TableRow key={person.id}>
                  <TableCell>
                    <div className="font-medium">{person.name}</div>
                    {person.email && (
                      <div className="text-xs text-connect-me-gray-1">{person.email}</div>
                    )}
                  </TableCell>
                  <TableCell>
                    <Badge variant="outline" className={riskBadgeClass(person.level)}>
                      {person.level}
                    </Badge>
                  </TableCell>
                  <TableCell className="text-connect-me-gray-2">
                    {person.daysSinceLastComplete === null
                      ? "Not recently"
                      : `${person.daysSinceLastComplete} days ago`}
                  </TableCell>
                  <TableCell className="text-xs text-connect-me-gray-2">
                    {person.reasons.length ? person.reasons.join(" · ") : "Less active lately"}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}

      {filteredList.length > 15 && (
        <div className="mt-2 text-right">
          <button
            type="button"
            onClick={() => setShowAll((prev) => !prev)}
            className="text-xs text-connect-me-blue-3 hover:underline"
          >
            {showAll ? "Show top 15" : `Show all ${filteredList.length}`}
          </button>
        </div>
      )}
    </div>
  );
};

export default DropoutRiskCard;
