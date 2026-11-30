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

test("rapid toggles count only agent-set offline→available within the window", () => {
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
