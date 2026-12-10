// Pure calculation for the agent performance reports: turns an agent's status
// change log into a day's timeline, totals per state/reason, and rapid-toggle
// flags. No database access here so the rules can be unit tested.

import {
  ON_A_CALL_CODE,
  reasonKey,
  type DaySummary,
  type LogEntry,
  type RawStatus,
  type ReasonSource,
  type ReasonTotals,
  type ReportState,
  type SentimentCounts,
  type TimelineSegment,
} from "@shared/agentAnalytics";

export interface StatusRow {
  eventId: string;
  statusAt: number; // epoch ms (Spoke's statusAt, not arrival time)
  status: RawStatus | "ringing";
  reasonCode: string | null;
  reasonLabel: string | null;
  snapshot: boolean; // recorded from a team roster after a restart, not a real change event
}

export interface Gap {
  start: number;
  end: number;
}

export interface DayInput {
  userId: string;
  displayName: string;
  date: string;
  dayStart: number;
  dayEnd: number;
  now: number;
  // Sorted by statusAt; may include the last row before dayStart (prior state).
  rows: StatusRow[];
  // Periods when the recorder (this server) was not running.
  gaps: Gap[];
  sourceOf: (status: string, code: string | null) => ReasonSource;
  rapidToggleSeconds: number;
  missedOffers: number;
  sentiment?: SentimentCounts;
}

export interface DayResult {
  summary: DaySummary;
  segments: TimelineSegment[];
  log: LogEntry[];
}

export function reportStateOf(row: Pick<StatusRow, "status" | "reasonCode">): ReportState {
  if (row.status === "available" || row.status === "ringing") return "available";
  if (row.status === "busy") return row.reasonCode === ON_A_CALL_CODE ? "on_call" : "busy";
  return "offline";
}

function sameSegment(a: TimelineSegment, b: TimelineSegment) {
  return a.state === b.state && (a.reasonCode || "") === (b.reasonCode || "") && a.end === b.start;
}

// Replace [start,end) of the segment list with a "nodata" segment.
function carveNoData(segments: TimelineSegment[], start: number, end: number): TimelineSegment[] {
  if (end <= start) return segments;
  const out: TimelineSegment[] = [];
  for (const s of segments) {
    if (s.end <= start || s.start >= end) {
      out.push(s);
      continue;
    }
    if (s.start < start) out.push({ ...s, end: start });
    if (s.end > end) out.push({ ...s, start: end });
  }
  out.push({ start, end, state: "nodata" });
  out.sort((a, b) => a.start - b.start);
  return out;
}

// Rapid toggle: the agent left Available (or ringing) for one or more
// Busy/Offline rows, every one of them set by the agent, and the row at
// `returnIdx` brings them back to Available. Returns when they left Available,
// or null if the excursion doesn't qualify (a system-set or snapshot step, or
// no Available row before it).
function excursionStart(rows: StatusRow[], returnIdx: number, sourceOf: DayInput["sourceOf"]): number | null {
  let left: number | null = null;
  for (let j = returnIdx - 1; j >= 0; j--) {
    const p = rows[j];
    if (p.status === "available" || p.status === "ringing") return left;
    if (p.snapshot || sourceOf(p.status, p.reasonCode) !== "agent") return null;
    left = p.statusAt;
  }
  return null;
}

export function computeDay(input: DayInput): DayResult {
  const { dayStart, now, rows, gaps, sourceOf, rapidToggleSeconds } = input;
  const end = Math.min(input.dayEnd, Math.max(now, dayStart));
  let segments: TimelineSegment[] = [];

  // 1. Each row's status holds until the next row (ordered by statusAt).
  const firstInOrAfter = rows.findIndex((r) => r.statusAt >= dayStart);
  const startIdx = firstInOrAfter === -1 ? rows.length - 1 : Math.max(0, firstInOrAfter - 1);
  const firstKnown = rows.length ? Math.max(dayStart, rows[Math.max(0, startIdx)].statusAt) : end;
  if (firstKnown > dayStart) segments.push({ start: dayStart, end: Math.min(firstKnown, end), state: "nodata" });

  for (let i = Math.max(0, startIdx); i < rows.length; i++) {
    const r = rows[i];
    const s = Math.max(dayStart, r.statusAt);
    const e = Math.min(end, i + 1 < rows.length ? rows[i + 1].statusAt : Infinity);
    if (e <= s) continue;
    const seg: TimelineSegment = {
      start: s,
      end: e,
      state: reportStateOf(r),
      ...(r.reasonCode ? { reasonCode: r.reasonCode } : {}),
      ...(r.reasonLabel ? { reasonLabel: r.reasonLabel } : {}),
    };
    const prev = segments[segments.length - 1];
    if (prev && sameSegment(prev, seg)) prev.end = e;
    else segments.push(seg);
  }

  // 2. Recorder downtime with no events delivered inside it is unknown time.
  // (Spoke retries for 24h, so events that land inside a gap mean it was
  // recovered and the gap is not carved out.)
  for (const g of gaps) {
    const gs = Math.max(g.start, dayStart);
    const ge = Math.min(g.end, end);
    if (ge <= gs) continue;
    const recovered = rows.some((r) => r.statusAt >= g.start && r.statusAt < g.end);
    if (!recovered) segments = carveNoData(segments, gs, ge);
  }
  // Merge adjacent nodata pieces.
  const merged: TimelineSegment[] = [];
  for (const s of segments) {
    const prev = merged[merged.length - 1];
    if (prev && sameSegment(prev, s)) prev.end = s.end;
    else merged.push({ ...s });
  }
  segments = merged.filter((s) => s.end > s.start);

  // 3. Totals.
  const totals = { available: 0, on_call: 0, busy: 0, offline: 0, nodata: 0 } as Record<ReportState, number>;
  const reasons: ReasonTotals = {};
  for (const s of segments) {
    const secs = (s.end - s.start) / 1000;
    totals[s.state] += secs;
    if (s.state === "busy" || s.state === "on_call" || s.state === "offline") {
      const status = s.state === "offline" ? "offline" : "busy";
      const k = reasonKey(status, s.reasonCode);
      (reasons[k] ??= { seconds: 0, count: 0 }).seconds += secs;
    }
  }

  // 4. Log entries, change counts, rapid toggles.
  const log: LogEntry[] = [];
  let rapidToggles = 0;
  let changes = 0;
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    if (r.statusAt < dayStart || r.statusAt >= input.dayEnd) continue;
    const next = rows[i + 1];
    const until = Math.min(end, next ? next.statusAt : Infinity);
    const status = r.status === "ringing" ? "available" : r.status;
    const source = sourceOf(r.status, r.reasonCode);
    let rapid = false;
    if (!r.snapshot && r.status === "available" && source === "agent") {
      const left = excursionStart(rows, i, sourceOf);
      if (left !== null && r.statusAt - left <= rapidToggleSeconds * 1000) {
        rapid = true;
        rapidToggles++;
      }
    }
    if (!r.snapshot) {
      changes++;
      if (status !== "available") {
        const k = reasonKey(status, r.reasonCode);
        (reasons[k] ??= { seconds: 0, count: 0 }).count += 1;
      }
    }
    log.push({
      eventId: r.eventId,
      statusAt: r.statusAt,
      status: r.status,
      reasonCode: r.reasonCode,
      reasonLabel: r.reasonLabel,
      source,
      snapshot: r.snapshot,
      duration: until > r.statusAt ? Math.round((until - r.statusAt) / 1000) : null,
      rapidToggle: rapid,
    });
  }

  const round = (n: number) => Math.round(n);
  for (const k of Object.keys(reasons)) reasons[k].seconds = round(reasons[k].seconds);

  return {
    segments,
    log,
    summary: {
      userId: input.userId,
      date: input.date,
      displayName: input.displayName,
      available: round(totals.available),
      onCall: round(totals.on_call),
      busy: round(totals.busy),
      offline: round(totals.offline),
      noData: round(totals.nodata),
      reasons,
      rapidToggles,
      changes,
      missedOffers: input.missedOffers,
      positive: input.sentiment?.positive ?? 0,
      neutral: input.sentiment?.neutral ?? 0,
      negative: input.sentiment?.negative ?? 0,
    },
  };
}

// ---------------------------------------------------------------------------
// Time-zone helpers: business days are the customer's local calendar days.
// ---------------------------------------------------------------------------

function tzOffsetMs(ms: number, tz: string): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: tz, hourCycle: "h23",
    year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", second: "2-digit",
  }).formatToParts(new Date(ms));
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value || 0);
  const asUtc = Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"), get("second"));
  return asUtc - Math.floor(ms / 1000) * 1000;
}

export function zonedDayStart(date: string, tz: string): number {
  const [y, m, d] = date.split("-").map(Number);
  const guess = Date.UTC(y, m - 1, d);
  let start = guess - tzOffsetMs(guess, tz);
  // Re-check once for DST transitions near midnight.
  start = guess - tzOffsetMs(start, tz);
  return start;
}

export function addDays(date: string, n: number): string {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

export function localDate(ms: number, tz: string): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(new Date(ms));
  const get = (t: string) => parts.find((p) => p.type === t)?.value || "00";
  return `${get("year")}-${get("month")}-${get("day")}`;
}

export function daysBetween(from: string, to: string): string[] {
  const out: string[] = [];
  for (let d = from; d <= to && out.length < 400; d = addDays(d, 1)) out.push(d);
  return out;
}

// Pull the reason code/label out of a raw availability payload. Spoke sends
// statusReason {code,label}; older payloads carry only notAvailableRule /
// notAvailableReason (e.g. busyOnACall / "On another call").
export function extractReason(raw: any, parsed?: { code?: string; label?: string }): { code: string | null; label: string | null } {
  const code = parsed?.code || (typeof raw?.notAvailableRule === "string" && raw.notAvailableRule.trim()) || null;
  let label = parsed?.label || (typeof raw?.notAvailableReason === "string" && raw.notAvailableReason.trim()) || null;
  if (!label && code === ON_A_CALL_CODE) label = "On a call";
  return { code, label };
}
