"use client";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { supabase } from "@/lib/supabase/client";
import toast from "react-hot-toast";

interface DropoffStat {
  role: string;
  month: string;
  active: number;
}

interface PairingHistoryPoint {
  captured_on: string;
  pairs: number;
}

interface ChartPoint {
  label: string;
  date: string;
  value: number;
}

const TUTOR_COLOR = "#0E5B94";
const STUDENT_COLOR = "#6AB2D7";
const PAIRING_COLOR = "#104A75";

const formatMonth = (iso: string) =>
  new Date(`${iso}T00:00:00`).toLocaleDateString("en-US", {
    month: "short",
    year: "2-digit",
  });

const shortDate = (isoDate: string) =>
  new Date(`${isoDate}T00:00:00`).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
  });

const MetricLineChart = ({
  title,
  subtitle,
  data,
  color,
  latestValue,
}: {
  title: string;
  subtitle: string;
  data: ChartPoint[];
  color: string;
  latestValue: number;
}) => {
  const renderTooltip = ({ active, payload }: any) => {
    if (!active || !payload?.length) return null;
    const row = payload[0].payload as ChartPoint;
    return (
      <div className="rounded border border-border bg-background px-3 py-2 text-xs shadow">
        <div className="font-medium">{row.label}</div>
        <div className="text-connect-me-gray-2">
          {row.value.toLocaleString()} {title.toLowerCase()}
        </div>
      </div>
    );
  };

  return (
    <div className="rounded-lg border border-border p-4">
      <div className="flex items-start justify-between gap-2 mb-3">
        <div>
          <p className="text-sm font-medium">{title}</p>
          <p className="text-xs text-connect-me-gray-1">{subtitle}</p>
        </div>
        <p className="text-2xl font-semibold tabular-nums">{latestValue.toLocaleString()}</p>
      </div>
      {data.length === 0 ? (
        <div className="text-xs text-muted-foreground py-8 text-center">No data available</div>
      ) : (
        <div style={{ width: "100%", height: 220 }}>
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={data} margin={{ top: 8, right: 12, bottom: 4, left: 0 }}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} />
              <XAxis
                dataKey="label"
                tick={{ fontSize: 10 }}
                interval="preserveStartEnd"
                minTickGap={24}
              />
              <YAxis tick={{ fontSize: 10 }} allowDecimals={false} width={36} />
              <Tooltip content={renderTooltip} />
              <Line
                type="monotone"
                dataKey="value"
                stroke={color}
                strokeWidth={2}
                dot={{ r: 2.5 }}
                activeDot={{ r: 4 }}
              />
            </LineChart>
          </ResponsiveContainer>
        </div>
      )}
    </div>
  );
};

const ActiveCountsCard = () => {
  const [dropoffRows, setDropoffRows] = useState<DropoffStat[]>([]);
  const [pairingHistory, setPairingHistory] = useState<PairingHistoryPoint[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);

  const latestRequestIdRef = useRef(0);

  const fetchStats = useCallback(async (isManualRefresh = false) => {
    const requestId = ++latestRequestIdRef.current;
    if (isManualRefresh) setIsRefreshing(true);
    else setIsLoading(true);
    try {
      const [dropoffRes, pairingRes] = await Promise.all([
        supabase.rpc("get_dropoff_stats"),
        supabase.rpc("get_pairing_length_history", { p_population: "active" }),
      ]);
      if (requestId !== latestRequestIdRef.current) return;
      if (dropoffRes.error) throw dropoffRes.error;
      if (pairingRes.error) throw pairingRes.error;
      setDropoffRows((dropoffRes.data ?? []) as DropoffStat[]);
      setPairingHistory((pairingRes.data ?? []) as PairingHistoryPoint[]);
    } catch (error) {
      if (requestId !== latestRequestIdRef.current) return;
      console.error(error);
      toast.error("Unable to load active metrics");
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

  const tutorData = useMemo<ChartPoint[]>(
    () =>
      dropoffRows
        .filter((r) => r.role === "Tutor")
        .sort((a, b) => a.month.localeCompare(b.month))
        .map((r) => ({ date: r.month, label: formatMonth(r.month), value: Number(r.active) })),
    [dropoffRows],
  );

  const studentData = useMemo<ChartPoint[]>(
    () =>
      dropoffRows
        .filter((r) => r.role === "Student")
        .sort((a, b) => a.month.localeCompare(b.month))
        .map((r) => ({ date: r.month, label: formatMonth(r.month), value: Number(r.active) })),
    [dropoffRows],
  );

  const pairingData = useMemo<ChartPoint[]>(
    () =>
      [...pairingHistory]
        .sort((a, b) => a.captured_on.localeCompare(b.captured_on))
        .map((p) => ({
          date: p.captured_on,
          label: shortDate(p.captured_on),
          value: Number(p.pairs),
        })),
    [pairingHistory],
  );

  if (isLoading) return <div>Loading active metrics...</div>;

  const latestTutors = tutorData.length ? tutorData[tutorData.length - 1].value : 0;
  const latestStudents = studentData.length ? studentData[studentData.length - 1].value : 0;
  const latestPairings = pairingData.length ? pairingData[pairingData.length - 1].value : 0;

  return (
    <div>
      <div className="flex items-center justify-end mb-3">
        <button
          type="button"
          onClick={() => fetchStats(true)}
          disabled={isRefreshing}
          className="text-xs text-connect-me-blue-3 hover:underline disabled:opacity-50"
        >
          {isRefreshing ? "Refreshing..." : "Refresh"}
        </button>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <MetricLineChart
          title="Active Tutors"
          subtitle="Monthly tutors with a completed session"
          data={tutorData}
          color={TUTOR_COLOR}
          latestValue={latestTutors}
        />
        <MetricLineChart
          title="Active Students"
          subtitle="Monthly students with a completed session"
          data={studentData}
          color={STUDENT_COLOR}
          latestValue={latestStudents}
        />
        <MetricLineChart
          title="Active Pairings"
          subtitle="Weekly snapshots over time"
          data={pairingData}
          color={PAIRING_COLOR}
          latestValue={latestPairings}
        />
      </div>
    </div>
  );
};

export default ActiveCountsCard;
