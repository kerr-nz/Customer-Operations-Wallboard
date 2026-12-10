import test from "node:test";
import assert from "node:assert/strict";
import { computeDay, zonedDayStart, localDate, addDays, extractReason, type StatusRow } from "./compute";
import { defaultReasonSource } from "@shared/agentAnalytics";

const H = 3600_000;
const M = 60_000;
const day = "2026-11-24";
const tz = "Pacific/Auckland";
const start = zonedDayStart(day, tz);
const end = zonedDayStart(addDays(day, 1), tz);

let n = 0;
function row(at: number, status: StatusRow["status"], code: string | null = null, extra: Partial<StatusRow> = {}): StatusRow {
  return { eventId: `e${n++}`, statusAt: at, status, reasonCode: code, reasonLabel: code, snapshot: false, ...extra };
}

function run(rows: StatusRow[], opts: { gaps?: { start: number; end: number }[]; now?: number } = {}) {
  return computeDay({
    userId: "u1", displayName: "Sarah", date: day, dayStart: start, dayEnd: end,
    now: opts.now ?? end + H, rows: rows.sort((a, b) => a.statusAt - b.statusAt),
    gaps: opts.gaps ?? [], sourceOf: (_s, c) => defaultReasonSource(c), rapidToggleSeconds: 60, missedOffers: 2,
  });
}

test("time-zone day boundaries", () => {
  assert.equal(localDate(start, tz), day);
  assert.equal(localDate(start - 1, tz), "2026-11-23");
  assert.equal(end - start, 24 * H);
});

test("status carried from before midnight and split into states", () => {
  const r = run([
    row(start - 5 * H, "offline", "offlineHours"),
    row(start + 8 * H, "available"),
    row(start + 9 * H, "ringing"),
    row(start + 9 * H + M, "busy", "busyOnACall"),
    row(start + 10 * H, "busy", "lunch"),
    row(start + 11 * H, "available"),
    row(start + 17 * H, "offline", "offlineHours"),
  ]);
  const s = r.summary;
  assert.equal(s.offline, 8 * 3600 + 7 * 3600);
  assert.equal(s.onCall, 59 * 60);
  assert.equal(s.busy, 3600);
  assert.equal(s.available, 3600 + 60 + 6 * 3600); // ringing counts as available
  assert.equal(s.noData, 0);
  assert.equal(s.reasons["busy:lunch"].seconds, 3600);
  assert.equal(s.reasons["busy:lunch"].count, 1);
  assert.equal(s.changes, 6);
  assert.equal(s.missedOffers, 2);
});

test("before the first recorded change is no data", () => {
  const r = run([row(start + 9 * H, "available")]);
  assert.equal(r.summary.noData, 9 * 3600);
  assert.equal(r.segments[0].state, "nodata");
});

test("recorder downtime with no events inside is no data; status resumes after", () => {
  const r = run([row(start + 8 * H, "available"), row(start + 16 * H, "offline")], {
    gaps: [{ start: start + 10 * H, end: start + 11 * H }],
  });
  assert.equal(r.summary.noData, 8 * 3600 + 3600);
  assert.equal(r.summary.available, 7 * 3600);
});

test("downtime recovered by retried events is not carved out", () => {
  const r = run([row(start + 8 * H, "available"), row(start + 10 * H + 30 * M, "busy", "lunch"), row(start + 12 * H, "available")], {
    gaps: [{ start: start + 10 * H, end: start + 11 * H }],
  });
  assert.equal(r.summary.noData, 8 * 3600);
  assert.equal(r.summary.busy, 90 * 60);
});

test("rapid toggles count agent-set offline→available within the window", () => {
  const r = run([
    row(start + 8 * H, "available"),
    row(start + 9 * H, "offline"),
    row(start + 9 * H + 30_000, "available"), // rapid
    row(start + 10 * H, "offline"),
    row(start + 10 * H + 5 * M, "available"), // too slow
    row(start + 17 * H, "offline", "offlineHours"),
    row(start + 17 * H + 20_000, "available"), // offline set by system → not counted
  ]);
  assert.equal(r.summary.rapidToggles, 1);
  assert.equal(r.log.filter((l) => l.rapidToggle).length, 1);
  assert.equal(r.log.find((l) => l.rapidToggle)!.statusAt, start + 9 * H + 30_000);
});

test("agent-picked Busy reason and back to Available is a rapid toggle", () => {
  const r = run([
    row(start + 8 * H, "available"),
    row(start + 9 * H, "busy", "lunch"),
    row(start + 9 * H + 20_000, "available"), // rapid
    row(start + 10 * H, "ringing"),
    row(start + 10 * H + 5_000, "busy", "meeting"), // starts from ringing (counts as Available)
    row(start + 10 * H + 40_000, "available"), // rapid
  ]);
  assert.equal(r.summary.rapidToggles, 2);
  assert.deepEqual(r.log.filter((l) => l.rapidToggle).map((l) => l.statusAt), [start + 9 * H + 20_000, start + 10 * H + 40_000]);
});

test("system-set Busy states (on a call, wrap-up) are never rapid toggles", () => {
  const r = run([
    row(start + 8 * H, "available"),
    row(start + 9 * H, "busy", "busyOnACall"),
    row(start + 9 * H + 20_000, "available"),
    row(start + 10 * H, "busy", "wrapUp"),
    row(start + 10 * H + 10_000, "available"),
  ]);
  assert.equal(r.summary.rapidToggles, 0);
});

test("a reason an admin marked System is not a rapid toggle", () => {
  const rows = [row(start + 8 * H, "available"), row(start + 9 * H, "busy", "training"), row(start + 9 * H + 10_000, "available")];
  const base = {
    userId: "u1", displayName: "Sarah", date: day, dayStart: start, dayEnd: end, now: end + H,
    gaps: [], rapidToggleSeconds: 60, missedOffers: 0,
  };
  const marked = computeDay({ ...base, rows, sourceOf: (_s, c) => (c === "training" ? "system" : defaultReasonSource(c)) });
  assert.equal(marked.summary.rapidToggles, 0);
  const unmarked = computeDay({ ...base, rows, sourceOf: (_s, c) => defaultReasonSource(c) });
  assert.equal(unmarked.summary.rapidToggles, 1);
});

test("chained agent-set excursion is timed from leaving Available", () => {
  const r = run([
    row(start + 8 * H, "available"),
    row(start + 9 * H, "busy", "lunch"),
    row(start + 9 * H + 20_000, "offline"),
    row(start + 9 * H + 50_000, "available"), // 50s after leaving Available → rapid
    row(start + 10 * H, "busy", "lunch"),
    row(start + 10 * H + 40_000, "offline"),
    row(start + 10 * H + 70_000, "available"), // only 30s offline but 70s since leaving Available → not rapid
    row(start + 11 * H, "busy", "lunch"),
    row(start + 11 * H + 5_000, "busy", "busyOnACall"),
    row(start + 11 * H + 20_000, "available"), // system step in the chain → not rapid
  ]);
  assert.equal(r.summary.rapidToggles, 1);
  assert.equal(r.log.find((l) => l.rapidToggle)!.statusAt, start + 9 * H + 50_000);
});

test("an excursion that didn't start from Available is not a rapid toggle", () => {
  const r = run([
    row(start + 8 * H, "offline", "offlineHours"),
    row(start + 9 * H, "busy", "lunch"),
    row(start + 9 * H + 20_000, "available"), // came from after-hours, not Available
  ]);
  assert.equal(r.summary.rapidToggles, 0);
  const first = run([row(start + 9 * H, "busy", "lunch"), row(start + 9 * H + 20_000, "available")]);
  assert.equal(first.summary.rapidToggles, 0); // no earlier Available row known
});

test("snapshots are time but not changes; today stops at now", () => {
  const now = start + 12 * H;
  const r = run([row(start + 8 * H, "available", null, { snapshot: true }), row(start + 10 * H, "busy", "lunch")], { now });
  assert.equal(r.summary.changes, 1);
  assert.equal(r.summary.available, 2 * 3600);
  assert.equal(r.summary.busy, 2 * 3600);
  assert.equal(r.segments[r.segments.length - 1].end, now);
});

test("out-of-order input is handled by statusAt order", () => {
  const rows = [row(start + 10 * H, "busy", "lunch"), row(start + 8 * H, "available"), row(start + 11 * H, "available")];
  const r = run(rows);
  assert.equal(r.summary.busy, 3600);
});

test("reason extraction falls back to notAvailableRule", () => {
  assert.deepEqual(extractReason({ notAvailableRule: "busyOnACall", notAvailableReason: "On another call" }), { code: "busyOnACall", label: "On another call" });
  assert.deepEqual(extractReason({}, { code: "lunch", label: "Lunch" }), { code: "lunch", label: "Lunch" });
  assert.deepEqual(extractReason({}), { code: null, label: null });
});

test("rapid toggles that start before midnight count on the day the agent returns", () => {
  const busy = run([
    row(start - 60_000, "available"),
    row(start - 10_000, "busy", "lunch"),
    row(start + 10_000, "available"), // 20s excursion across midnight → rapid
  ]);
  assert.equal(busy.summary.rapidToggles, 1);
  assert.equal(busy.log.length, 1); // pre-midnight rows aren't logged for this day
  assert.equal(busy.summary.changes, 1);
  assert.equal(busy.summary.busy, 10); // busy carried past midnight until the return
  const offline = run([
    row(start - 2 * H, "available"),
    row(start - 30_000, "offline"),
    row(start + 20_000, "available"), // 50s → rapid
  ]);
  assert.equal(offline.summary.rapidToggles, 1);
  assert.equal(offline.summary.offline, 20);
  const slow = run([
    row(start - 2 * H, "available"),
    row(start - 50_000, "busy", "lunch"),
    row(start - 30_000, "offline"),
    row(start + 20_000, "available"), // 70s since leaving Available → not rapid
  ]);
  assert.equal(slow.summary.rapidToggles, 0);
});

test("sentiment counts are carried into the day summary (zero when none)", () => {
  const base = {
    userId: "u1", displayName: "Sarah", date: day, dayStart: start, dayEnd: end, now: end + H,
    gaps: [], rapidToggleSeconds: 60, missedOffers: 0, sourceOf: (_s: string, c: string | null) => defaultReasonSource(c),
  };
  const withS = computeDay({ ...base, rows: [], sentiment: { positive: 3, neutral: 1, negative: 2 } });
  assert.equal(withS.summary.positive, 3);
  assert.equal(withS.summary.neutral, 1);
  assert.equal(withS.summary.negative, 2);
  assert.equal(withS.summary.noData, 24 * 3600); // no status rows: whole day is no data
  const none = computeDay({ ...base, rows: [row(start + 8 * H, "available")] });
  assert.deepEqual([none.summary.positive, none.summary.neutral, none.summary.negative], [0, 0, 0]);
});
