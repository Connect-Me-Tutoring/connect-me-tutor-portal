"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { formatInTimeZone } from "date-fns-tz";
import toast from "react-hot-toast";
import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  ChevronRight,
  Loader2,
  Mail,
  RefreshCw,
  Users,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import SpotCheckCcSettings from "@/components/admin/SpotCheckCcSettings";
import { TICKET_STATUS_LABELS, TICKET_STATUSES } from "@/constants/tickets";
import {
  getSpotCheckItems,
  getSpotCheckTally,
  removeSpotCheckStrike,
  restoreSpotCheckHour,
  updateSpotCheckReviewStatus,
  type SpotCheckItem,
  type SpotCheckReviewStatus,
  type StudentTallyRow,
  type TutorTallyRow,
} from "@/lib/actions/spot-check/server.actions";
import { SPOT_CHECK_TIME_ZONE } from "@/lib/spot-check/email-content";
import { spotCheckOutcomeLabel } from "@/lib/spot-check/labels";
import { SPOT_CHECK_RULES } from "@/lib/spot-check/rules";
import { cn } from "@/lib/utils";

const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const ALL = "all";
const ONGOING = "ongoing";

const STRIKE_OR_REVOKE = "bg-destructive/10 text-destructive hover:bg-destructive/10";
const EMAIL = "bg-secondary text-secondary-foreground hover:bg-secondary";
const OPERATIONS = "bg-connect-me-blue-1 text-connect-me-blue-5 hover:bg-connect-me-blue-1";

/** Badge colors by outcome. Kept here because Tailwind doesn't scan lib/ for classes. */
const OUTCOME_STYLES: Record<string, string> = {
  did_not_happen: EMAIL,
  too_short: EMAIL,
  revoke_marked_complete: STRIKE_OR_REVOKE,
  revoke_no_wait: STRIKE_OR_REVOKE,
  tutor_no_show: STRIKE_OR_REVOKE,
  late_cancel_warning: EMAIL,
  late_cancel_strike: STRIKE_OR_REVOKE,
  emergency: EMAIL,
  emergency_ticket: OPERATIONS,
  ops_review: OPERATIONS,
};

const etDay = (iso: string | null) =>
  iso ? formatInTimeZone(iso, SPOT_CHECK_TIME_ZONE, "EEEE") : "";
const etDate = (iso: string | null) =>
  iso ? formatInTimeZone(iso, SPOT_CHECK_TIME_ZONE, "yyyy-MM-dd") : "";
const shortDate = (ymd: string) => (ymd ? `${Number(ymd.slice(5, 7))}/${ymd.slice(8)}` : "");

function FilterSelect(props: {
  id: string;
  label: string;
  value: string;
  onChange: (v: string) => void;
  options: { value: string; label: string }[];
}) {
  return (
    <div className="w-full sm:w-[160px]">
      <Select value={props.value} onValueChange={props.onChange}>
        <SelectTrigger id={props.id} aria-label={props.label}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {props.options.map((o) => (
            <SelectItem key={o.value} value={o.value}>
              {o.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}

/** Spot-check emails as a queue for operations, inside the Tickets page. */
export default function SpotCheckTab() {
  const [items, setItems] = useState<SpotCheckItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [day, setDay] = useState(ALL);
  const [date, setDate] = useState(ALL);
  const [outcome, setOutcome] = useState(ALL);
  const [status, setStatus] = useState(ONGOING);
  const [openId, setOpenId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [ccOpen, setCcOpen] = useState(false);
  const [tallyOpen, setTallyOpen] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setItems(await getSpotCheckItems());
    } catch {
      toast.error("Couldn't load spot checks.");
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => void load(), [load]);

  const dates = useMemo(
    () => [...new Set(items.map((i) => etDate(i.sessionDate)).filter(Boolean))].sort().reverse(),
    [items],
  );
  const outcomes = useMemo(() => [...new Set(items.map((i) => i.outcome))].sort(), [items]);

  const visible = items.filter(
    (i) =>
      (day === ALL || etDay(i.sessionDate) === day) &&
      (date === ALL || etDate(i.sessionDate) === date) &&
      (outcome === ALL || i.outcome === outcome) &&
      (status === ALL ||
        (status === ONGOING
          ? ["open", "in_progress"].includes(i.reviewStatus)
          : i.reviewStatus === status)),
  );
  const hasDryRun = items.some((i) => i.dryRun);
  const ongoingCount = items.filter((i) => ["open", "in_progress"].includes(i.reviewStatus)).length;

  const patch = (id: string, changes: Partial<SpotCheckItem>) =>
    setItems((current) => current.map((i) => (i.id === id ? { ...i, ...changes } : i)));

  const changeStatus = async (item: SpotCheckItem, next: SpotCheckReviewStatus) => {
    const previous = item.reviewStatus;
    patch(item.id, { reviewStatus: next });
    try {
      await updateSpotCheckReviewStatus(item.id, next);
    } catch {
      patch(item.id, { reviewStatus: previous });
      toast.error("Couldn't update the status.");
    }
  };

  const act = async (item: SpotCheckItem, action: "restore" | "unstrike") => {
    setBusyId(item.id);
    try {
      const { error } =
        action === "restore"
          ? await restoreSpotCheckHour(item.id)
          : await removeSpotCheckStrike(item.id);
      if (error) toast.error(error);
      else {
        const done = action === "restore" ? "Hour restored" : "Strike removed";
        toast.success(`${done}. This session won't be checked again.`);
      }
      await load();
    } catch {
      toast.error("That didn't work. Please try again.");
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-sm text-muted-foreground">{ongoingCount} ongoing · last 90 days</p>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={() => setCcOpen(true)}>
            <Mail className="mr-2 h-4 w-4" /> CC settings
          </Button>
          <Button
            variant="outline"
            className={cn(
              tallyOpen &&
                "border-connect-me-blue-3 bg-connect-me-blue-3 text-white hover:bg-connect-me-blue-4 hover:text-white",
            )}
            aria-expanded={tallyOpen}
            onClick={() => setTallyOpen((o) => !o)}
          >
            <Users className="mr-2 h-4 w-4" /> Strike tally
          </Button>
          <Button
            variant="ghost"
            size="icon"
            onClick={load}
            disabled={loading}
            aria-label="Refresh"
          >
            <RefreshCw className={cn("h-4 w-4", loading && "animate-spin")} />
          </Button>
        </div>
      </div>
      <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
        <FilterSelect
          id="sc-day"
          label="Day"
          value={day}
          onChange={setDay}
          options={[
            { value: ALL, label: "All days" },
            ...WEEKDAYS.map((d) => ({ value: d, label: d })),
          ]}
        />
        <FilterSelect
          id="sc-date"
          label="Date"
          value={date}
          onChange={setDate}
          options={[
            { value: ALL, label: "All dates" },
            ...dates.map((d) => ({
              value: d,
              label: `${shortDate(d)} (${etDay(`${d}T16:00:00Z`).slice(0, 3)})`,
            })),
          ]}
        />
        <FilterSelect
          id="sc-type"
          label="Email"
          value={outcome}
          onChange={setOutcome}
          options={[
            { value: ALL, label: "All types" },
            ...outcomes.map((o) => ({ value: o, label: spotCheckOutcomeLabel(o) })),
          ]}
        />
        <FilterSelect
          id="sc-status"
          label="Status"
          value={status}
          onChange={setStatus}
          options={[
            { value: ONGOING, label: "Ongoing" },
            { value: ALL, label: "All statuses" },
            ...TICKET_STATUSES.map((s) => ({ value: s, label: TICKET_STATUS_LABELS[s] })),
          ]}
        />
      </div>

      {tallyOpen && <StrikeTally />}

      {hasDryRun && (
        <p className="rounded-md border border-border bg-muted px-3 py-2 text-sm text-muted-foreground">
          Rows marked <strong>Dry run</strong> show what the system would have sent. No email went
          out and no session was changed.
        </p>
      )}

      {loading ? (
        <div className="flex h-40 items-center justify-center text-muted-foreground">
          <Loader2 className="h-5 w-5 animate-spin" />
        </div>
      ) : (
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-8" />
                <TableHead className="hidden md:table-cell">Day</TableHead>
                <TableHead>Date</TableHead>
                <TableHead>Tutor</TableHead>
                <TableHead className="hidden md:table-cell">Student</TableHead>
                <TableHead>Email sent</TableHead>
                <TableHead>Status</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {visible.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={7} className="py-8 text-center text-muted-foreground">
                    Nothing matches these filters.
                  </TableCell>
                </TableRow>
              ) : (
                visible.map((item) => {
                  const open = openId === item.id;
                  return (
                    <React.Fragment key={item.id}>
                      <TableRow
                        className={cn("cursor-pointer", open && "bg-muted/60")}
                        onClick={() => setOpenId(open ? null : item.id)}
                        aria-expanded={open}
                      >
                        <TableCell>
                          {open ? (
                            <ChevronDown className="h-4 w-4" />
                          ) : (
                            <ChevronRight className="h-4 w-4" />
                          )}
                        </TableCell>
                        <TableCell className="hidden whitespace-nowrap md:table-cell">
                          {etDay(item.sessionDate).slice(0, 3)}
                        </TableCell>
                        <TableCell className="whitespace-nowrap">
                          <span className="md:hidden">{etDay(item.sessionDate).slice(0, 3)} </span>
                          {shortDate(etDate(item.sessionDate))}
                        </TableCell>
                        <TableCell className="whitespace-nowrap">{item.tutorName}</TableCell>
                        <TableCell className="hidden whitespace-nowrap md:table-cell">
                          {item.studentName}
                        </TableCell>
                        <TableCell>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <Badge
                              className={cn("lg:whitespace-nowrap", OUTCOME_STYLES[item.outcome])}
                            >
                              {spotCheckOutcomeLabel(item.outcome)}
                            </Badge>
                            {item.dryRun && <Badge variant="outline">Dry run</Badge>}
                            {item.checkpoint === "revoke" && (
                              <Badge variant="outline">Later exit form</Badge>
                            )}
                            {item.locked && <Badge variant="outline">Locked</Badge>}
                          </div>
                        </TableCell>
                        <TableCell onClick={(e) => e.stopPropagation()}>
                          <Select
                            value={item.reviewStatus}
                            onValueChange={(v) => changeStatus(item, v as SpotCheckReviewStatus)}
                          >
                            <SelectTrigger className="h-8 w-[140px]" aria-label="Status">
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              {TICKET_STATUSES.map((s) => (
                                <SelectItem key={s} value={s}>
                                  {TICKET_STATUS_LABELS[s]}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </TableCell>
                      </TableRow>
                      {open && (
                        <TableRow className="bg-muted/40 hover:bg-muted/40">
                          <TableCell colSpan={7}>
                            <SpotCheckDetails item={item} busy={busyId === item.id} onAct={act} />
                          </TableCell>
                        </TableRow>
                      )}
                    </React.Fragment>
                  );
                })
              )}
            </TableBody>
          </Table>
        </div>
      )}

      <Dialog open={ccOpen} onOpenChange={setCcOpen}>
        <DialogContent className="max-w-4xl">
          <DialogHeader>
            <DialogTitle>CC settings</DialogTitle>
          </DialogHeader>
          <SpotCheckCcSettings />
        </DialogContent>
      </Dialog>
    </div>
  );
}

function SpotCheckDetails({
  item,
  busy,
  onAct,
}: {
  item: SpotCheckItem;
  busy: boolean;
  onAct: (item: SpotCheckItem, action: "restore" | "unstrike") => void;
}) {
  const d = item.details as Record<string, unknown>;
  const minutes =
    typeof d.togetherMinutes === "number"
      ? `Together ${d.togetherMinutes} min · tutor ${d.tutorMinutes} min · student ${d.studentMinutes} min`
      : null;
  // Independent of the lock: removing a strike locks the session but leaves its hour removed.
  const canRestore = item.hourRevoked && !item.hourRestoredAt && !item.dryRun;
  const canUnstrike = item.strikeGiven && !item.strikeRemovedAt && !item.dryRun;

  return (
    <div className="space-y-3 py-1 text-sm">
      <p>
        <span className="font-semibold">Why: </span>
        {item.reason || spotCheckOutcomeLabel(item.outcome)}
      </p>
      {minutes && <p className="text-muted-foreground">{minutes} (from the scheduled start)</p>}
      {(canRestore ||
        canUnstrike ||
        item.locked ||
        item.strikeRemovedAt ||
        item.hourRestoredAt) && (
        <div className="flex flex-wrap items-center gap-2">
          {canRestore && (
            <Button
              size="sm"
              variant="outline"
              disabled={busy}
              onClick={() => onAct(item, "restore")}
            >
              Restore hour
            </Button>
          )}
          {canUnstrike && (
            <Button
              size="sm"
              variant="outline"
              disabled={busy}
              onClick={() => onAct(item, "unstrike")}
            >
              Remove strike
            </Button>
          )}
          {item.hourRestoredAt && <span className="text-connect-me-blue-3">Hour restored.</span>}
          {item.strikeRemovedAt && <span className="text-connect-me-blue-3">Strike removed.</span>}
          {item.locked && (
            <span className="text-connect-me-blue-3">
              Locked: the system won&apos;t check this session again.
            </span>
          )}
        </div>
      )}
      {item.emailType ? (
        <div className="max-w-3xl rounded-md border border-border bg-background">
          <dl className="grid grid-cols-[6rem_minmax(0,1fr)] gap-x-3 gap-y-1 border-b border-border p-3">
            <dt className="text-muted-foreground">Subject</dt>
            <dd className="font-medium">{item.emailSubject ?? "(dry run: not sent)"}</dd>
            <dt className="text-muted-foreground">To</dt>
            <dd className="break-all">{item.emailTo.join(", ") || "None"}</dd>
            <dt className="text-muted-foreground">CC</dt>
            <dd className="break-all">{item.emailCc.join(", ") || "None"}</dd>
            <dt className="text-muted-foreground">Sent</dt>
            <dd>
              {item.emailSentAt ? (
                formatInTimeZone(item.emailSentAt, SPOT_CHECK_TIME_ZONE, "MMM d, h:mm a 'ET'")
              ) : item.emailError ? (
                <span className="text-destructive">Failed: {item.emailError}</span>
              ) : (
                "Not sent"
              )}
            </dd>
          </dl>
          <p className="p-3 text-muted-foreground">
            The full email is in the Email Manager log. Replies go to operations@.
          </p>
        </div>
      ) : (
        <p className="text-muted-foreground">
          {item.checkpoint === "revoke" && item.outcome !== "ops_review"
            ? "The exit form came in after the first check. No new email: the first one already told the tutor this session doesn't earn an hour."
            : "No email goes out for this one; it needs a person to check."}
        </p>
      )}
    </div>
  );
}

type SortKey<T> = { key: keyof T; dir: 1 | -1 };

function useSorted<T>(rows: T[], initial: SortKey<T>) {
  const [sort, setSort] = useState(initial);
  const sorted = [...rows].sort((a, b) => {
    const x = a[sort.key];
    const y = b[sort.key];
    return (
      (typeof x === "string" ? String(x).localeCompare(String(y)) : Number(x) - Number(y)) *
      sort.dir
    );
  });
  const toggle = (key: keyof T) =>
    setSort((s) =>
      s.key === key ? { key, dir: s.dir === 1 ? -1 : 1 } : { key, dir: key === "name" ? 1 : -1 },
    );
  return { sorted, sort, toggle };
}

function SortHead<T>({
  label,
  k,
  sort,
  toggle,
  numeric = true,
  className,
}: {
  label: string;
  k: keyof T;
  sort: SortKey<T>;
  toggle: (k: keyof T) => void;
  numeric?: boolean;
  className?: string;
}) {
  const active = sort.key === k;
  return (
    <TableHead
      className={cn(
        "h-auto border border-border bg-muted p-0 align-bottom",
        numeric && "text-right",
        className,
      )}
      aria-sort={active ? (sort.dir === 1 ? "ascending" : "descending") : "none"}
    >
      <button
        type="button"
        className={cn(
          "flex w-full items-end gap-1 px-2 py-2 text-left font-medium leading-tight",
          numeric && "justify-end text-right",
        )}
        onClick={() => toggle(k)}
      >
        {label}
        {active &&
          (sort.dir === 1 ? <ArrowUp className="h-3 w-3" /> : <ArrowDown className="h-3 w-3" />)}
      </button>
    </TableHead>
  );
}

const cell = "border border-border px-2 py-1.5";
const num = (v: number, limit?: number) => (
  <TableCell
    className={cn(
      cell,
      "text-right tabular-nums",
      v === 0 && "text-muted-foreground",
      limit !== undefined && v >= limit && "bg-destructive/10 font-semibold text-destructive",
    )}
  >
    {v}
  </TableCell>
);

/** Spreadsheet-style tallies: tutors (strikes) and students (flags). */
function StrikeTally() {
  const [data, setData] = useState<{ tutors: TutorTallyRow[]; students: StudentTallyRow[] } | null>(
    null,
  );
  const [minStrikes, setMinStrikes] = useState("0");
  useEffect(() => {
    getSpotCheckTally()
      .then(setData)
      .catch(() => toast.error("Couldn't load the strike tally."));
  }, []);
  const tutors = useSorted<TutorTallyRow>(
    (data?.tutors ?? []).filter((t) => t.activeStrikes >= Number(minStrikes)),
    { key: "activeStrikes", dir: -1 },
  );
  const students = useSorted<StudentTallyRow>(data?.students ?? [], { key: "noShows", dir: -1 });

  if (!data) {
    return (
      <div className="flex h-24 items-center justify-center rounded-lg border border-border text-muted-foreground">
        <Loader2 className="h-5 w-5 animate-spin" />
      </div>
    );
  }

  return (
    <div className="space-y-6 rounded-lg border border-border p-4">
      <div>
        <div className="mb-2 flex flex-wrap items-end justify-between gap-2">
          <h3 className="font-semibold">Tutors</h3>
          <div className="flex items-center gap-2 text-sm">
            <label htmlFor="sc-min-strikes" className="text-muted-foreground">
              Show
            </label>
            <Select value={minStrikes} onValueChange={setMinStrikes}>
              <SelectTrigger id="sc-min-strikes" className="h-8 w-[230px]">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="0">All tutors</SelectItem>
                <SelectItem value="1">1+ active strikes</SelectItem>
                <SelectItem value={String(SPOT_CHECK_RULES.strikesForTicket)}>
                  {SPOT_CHECK_RULES.strikesForTicket}+ active strikes (probation)
                </SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>
        <p className="mb-2 text-xs text-muted-foreground">
          Active strikes expire after 3 months. The 60-day counts reset when a strike or an
          operations ticket is given.
        </p>
        <div className="overflow-x-auto">
          <Table className="table-fixed border-collapse text-sm">
            <TableHeader>
              <TableRow>
                <SortHead<TutorTallyRow>
                  label="Tutor"
                  k="name"
                  numeric={false}
                  className="w-[22%]"
                  sort={tutors.sort}
                  toggle={tutors.toggle}
                />
                <SortHead<TutorTallyRow>
                  label="Active strikes (3 mo)"
                  k="activeStrikes"
                  sort={tutors.sort}
                  toggle={tutors.toggle}
                />
                <SortHead<TutorTallyRow>
                  label="No-shows (all time)"
                  k="tutorNoShows"
                  sort={tutors.sort}
                  toggle={tutors.toggle}
                />
                <SortHead<TutorTallyRow>
                  label="Late-cancel strikes (all time)"
                  k="lateCancelStrikes"
                  sort={tutors.sort}
                  toggle={tutors.toggle}
                />
                <SortHead<TutorTallyRow>
                  label="Late cancels (60 days)"
                  k="lateCancelCounter"
                  sort={tutors.sort}
                  toggle={tutors.toggle}
                />
                <SortHead<TutorTallyRow>
                  label="Emergencies (60 days)"
                  k="emergencyCounter"
                  sort={tutors.sort}
                  toggle={tutors.toggle}
                />
                <SortHead<TutorTallyRow>
                  label="Hours removed (all time)"
                  k="hoursRemoved"
                  sort={tutors.sort}
                  toggle={tutors.toggle}
                />
              </TableRow>
            </TableHeader>
            <TableBody>
              {tutors.sorted.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={7} className={cn(cell, "text-muted-foreground")}>
                    {Number(minStrikes) > 0
                      ? `No tutors with ${minStrikes}+ active strikes.`
                      : "No spot-check history yet."}
                  </TableCell>
                </TableRow>
              ) : (
                tutors.sorted.map((t) => (
                  <TableRow key={t.tutorId}>
                    <TableCell className={cn(cell, "break-words")}>{t.name}</TableCell>
                    {num(t.activeStrikes, SPOT_CHECK_RULES.strikesForTicket)}
                    {num(t.tutorNoShows)}
                    {num(t.lateCancelStrikes)}
                    {num(t.lateCancelCounter)}
                    {num(t.emergencyCounter)}
                    {num(t.hoursRemoved)}
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </div>
      </div>
      <div>
        <h3 className="mb-2 font-semibold">Students</h3>
        <div className="overflow-x-auto">
          <Table className="table-fixed border-collapse text-sm">
            <TableHeader>
              <TableRow>
                <SortHead<StudentTallyRow>
                  label="Student"
                  k="name"
                  numeric={false}
                  className="w-[26%]"
                  sort={students.sort}
                  toggle={students.toggle}
                />
                <SortHead<StudentTallyRow>
                  label="No-shows"
                  k="noShows"
                  sort={students.sort}
                  toggle={students.toggle}
                />
                <SortHead<StudentTallyRow>
                  label="Late cancels"
                  k="lateCancels"
                  sort={students.sort}
                  toggle={students.toggle}
                />
                <SortHead<StudentTallyRow>
                  label="Too-short sessions"
                  k="tooShort"
                  sort={students.sort}
                  toggle={students.toggle}
                />
                <SortHead<StudentTallyRow>
                  label="Sessions that didn't happen"
                  k="didNotHappen"
                  sort={students.sort}
                  toggle={students.toggle}
                />
              </TableRow>
            </TableHeader>
            <TableBody>
              {students.sorted.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={5} className={cn(cell, "text-muted-foreground")}>
                    No spot-check history yet.
                  </TableCell>
                </TableRow>
              ) : (
                students.sorted.map((s) => (
                  <TableRow key={s.studentId}>
                    <TableCell className={cn(cell, "break-words")}>{s.name}</TableCell>
                    {num(s.noShows)}
                    {num(s.lateCancels)}
                    {num(s.tooShort)}
                    {num(s.didNotHappen)}
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </div>
        <p className="mt-2 text-xs text-muted-foreground">
          Students don&apos;t get strikes; these count flagged sessions. Tutor strikes expire after{" "}
          {SPOT_CHECK_RULES.strikeMonths} months; counters cover the last{" "}
          {SPOT_CHECK_RULES.counterWindowDays} days.
        </p>
      </div>
    </div>
  );
}
