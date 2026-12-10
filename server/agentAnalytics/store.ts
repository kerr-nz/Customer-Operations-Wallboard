// Recording and storage for the agent performance reports.
//
// Two layers:
//   - agent_status_log: one row per status change, kept LOG_RETENTION_DAYS.
//   - agent_daily_summary: one row per agent per local day, kept a year.
// Plus a daily team roster (from team.availability.updated), a missed-offer
// log (from call events), the status-reason catalogue, and recorder uptime so
// server downtime shows as "No data".

import type pg from "pg";
import {
  DEFAULT_RAPID_TOGGLE_SECONDS,
  LOG_RETENTION_DAYS,
  SUMMARY_RETENTION_DAYS,
  defaultReasonSource,
  type DaySummary,
  type RawStatus,
  type ReasonCatalogueEntry,
  type ReasonSource,
  type CallSentiment,
} from "@shared/agentAnalytics";
import { parseStatusReason } from "@shared/availability";
import { AGENT_ANALYTICS_SCHEMA } from "./schema";
import { findCallHandler, insertCallSentiment, sentimentByUser, sentimentUsersBetween } from "./sentiment";
import {
  addDays,
  computeDay,
  extractReason,
  localDate,
  zonedDayStart,
  type DayResult,
  type Gap,
  type StatusRow,
} from "./compute";

// Keep a little extra log beyond the 30 visible days so day 30 still knows
// the status the agent was in at midnight.
const LOG_KEEP_DAYS = LOG_RETENTION_DAYS + 2;
const GAP_THRESHOLD_MS = 2 * 60 * 1000;
const HEARTBEAT_MS = 60 * 1000;


let pool: pg.Pool;
let uptimeId: number | null = null;

// customer|user -> latest statusAt (ms) we have recorded
const lastKnown = new Map<string, number>();
// customer|team|date -> user -> email written today (re-written when the email changes)
const rosterWritten = new Map<string, Map<string, string | null>>();
// customer -> (status:code -> source override)
const sourceOverrides = new Map<string, Map<string, ReasonSource>>();
// customer -> timezone (kept fresh by the webhook path)
const customerTz = new Map<string, string>();

export function rawStatusOf(s: unknown): RawStatus | "ringing" {
  if (s === "available" || s === "busy" || s === "ringing") return s;
  return "offline";
}

export function getRapidToggleSecondsCached(): number {
  return rapidToggleSeconds;
}
let rapidToggleSeconds = DEFAULT_RAPID_TOGGLE_SECONDS;

async function loadSettings() {
  const r = await pool.query("SELECT value FROM app_settings WHERE key = 'agent_rapid_toggle_seconds'");
  const n = Number(r.rows[0]?.value);
  rapidToggleSeconds = Number.isFinite(n) && n > 0 ? n : DEFAULT_RAPID_TOGGLE_SECONDS;
}

// Clear the "stored" markers for days still inside the change-log window so
// the summary job rebuilds them (older days have no log to recompute from).
// One extra day covers customers whose local date is behind UTC; the summary
// job only revisits days inside each customer's own local window.
async function invalidateLogWindowSummaries() {
  await pool.query("DELETE FROM agent_summary_runs WHERE date >= $1", [addDays(new Date().toISOString().slice(0, 10), -(LOG_RETENTION_DAYS + 1))]);
}

export async function setRapidToggleSeconds(n: number) {
  await pool.query(
    "INSERT INTO app_settings (key, value) VALUES ('agent_rapid_toggle_seconds', $1) ON CONFLICT (key) DO UPDATE SET value = $1",
    [String(n)],
  );
  rapidToggleSeconds = n;
  // Rapid-toggle counts in stored summaries change: recompute the log window.
  await invalidateLogWindowSummaries();
}

// Bump when the rapid-toggle rule changes so stored days inside the log window
// are recomputed once (not on every boot). v2: Busy (agent-set) excursions count.
const RAPID_TOGGLE_RULE_VERSION = "2";

async function applyRapidToggleRuleVersion() {
  const r = await pool.query("SELECT value FROM app_settings WHERE key = 'agent_rapid_toggle_rule_version'");
  if (r.rows[0]?.value === RAPID_TOGGLE_RULE_VERSION) return;
  await invalidateLogWindowSummaries();
  // Delete + insert rather than ON CONFLICT: on older databases the unique
  // index on app_settings.key is created later in startup.
  await pool.query("DELETE FROM app_settings WHERE key = 'agent_rapid_toggle_rule_version'");
  await pool.query("INSERT INTO app_settings (key, value) VALUES ('agent_rapid_toggle_rule_version', $1)", [RAPID_TOGGLE_RULE_VERSION]);
  console.log("[agent-analytics] rapid-toggle rule updated; recomputing stored days in the log window");
}

async function loadSourceOverrides(customerId?: string) {
  const r = await pool.query(
    `SELECT customer_id, status, code, source FROM agent_status_reasons WHERE source IS NOT NULL${customerId ? " AND customer_id = $1" : ""}`,
    customerId ? [customerId] : [],
  );
  if (customerId) sourceOverrides.set(customerId, new Map());
  for (const row of r.rows) {
    let m = sourceOverrides.get(row.customer_id);
    if (!m) sourceOverrides.set(row.customer_id, (m = new Map()));
    m.set(`${row.status}:${row.code}`, row.source);
  }
}

export function sourceResolver(customerId: string) {
  const overrides = sourceOverrides.get(customerId);
  return (status: string, code: string | null): ReasonSource => {
    // Ringing means the phone system is offering a call, not an agent choice.
    if (status === "ringing") return "system";
    if (code && overrides?.has(`${status}:${code}`)) return overrides.get(`${status}:${code}`)!;
    return defaultReasonSource(code);
  };
}

export async function initAgentAnalytics(p: pg.Pool) {
  pool = p;
  for (const stmt of AGENT_ANALYTICS_SCHEMA) await pool.query(stmt);
  await loadSettings();
  await applyRapidToggleRuleVersion();
  await loadSourceOverrides();
  const r = await pool.query("INSERT INTO agent_recorder_uptime (started_at, last_seen) VALUES (now(), now()) RETURNING id");
  uptimeId = r.rows[0].id;
  setInterval(() => {
    pool.query("UPDATE agent_recorder_uptime SET last_seen = now() WHERE id = $1", [uptimeId]).catch((err) =>
      console.error("[agent-analytics] heartbeat failed:", err),
    );
  }, HEARTBEAT_MS).unref();
}

// Tests: point the recorder at a pool without the startup side effects
// (uptime row, heartbeat) that initAgentAnalytics performs.
export function useAgentAnalyticsPoolForTests(p: pg.Pool) {
  pool = p;
}

function tzFor(customerId: string): string {
  return customerTz.get(customerId) || "UTC";
}

// A late event for a finished day: clear that day's "stored" marker (and the
// following days, whose carried-over status may change) so the summary job
// recalculates them. Persisted in the database so a restart can't lose it.
function markDirtyIfPast(customerId: string, _userId: string, ms: number) {
  const tz = tzFor(customerId);
  const day = localDate(ms, tz);
  const today = localDate(Date.now(), tz);
  if (day >= today) return;
  pool
    .query("DELETE FROM agent_summary_runs WHERE customer_id = $1 AND date >= $2", [customerId, day])
    .catch((err) => console.error("[agent-analytics] failed to mark day for recompute:", err));
}

async function getLastKnown(customerId: string, userId: string): Promise<number> {
  const key = `${customerId}|${userId}`;
  if (lastKnown.has(key)) return lastKnown.get(key)!;
  const r = await pool.query(
    "SELECT max(status_at) AS at FROM agent_status_log WHERE customer_id = $1 AND user_id = $2",
    [customerId, userId],
  );
  const at = r.rows[0]?.at ? new Date(r.rows[0].at).getTime() : 0;
  lastKnown.set(key, at);
  return at;
}

function statusAtMs(raw: any): number {
  const ts = Number(raw?.statusTimestamp);
  if (Number.isFinite(ts) && ts > 0) return ts < 1e12 ? ts * 1000 : ts;
  const p = Date.parse(raw?.statusAt);
  return Number.isFinite(p) ? p : Date.now();
}

async function upsertReason(customerId: string, status: string, code: string, label: string | null, at: Date) {
  await pool.query(
    `INSERT INTO agent_status_reasons (customer_id, status, code, label, first_seen, last_seen)
     VALUES ($1, $2, $3, $4, $5, $5)
     ON CONFLICT (customer_id, status, code) DO UPDATE SET
       label = CASE WHEN EXCLUDED.last_seen >= agent_status_reasons.last_seen AND EXCLUDED.label IS NOT NULL THEN EXCLUDED.label ELSE agent_status_reasons.label END,
       first_seen = LEAST(agent_status_reasons.first_seen, EXCLUDED.first_seen),
       last_seen = GREATEST(agent_status_reasons.last_seen, EXCLUDED.last_seen)`,
    [customerId, status, code, label, at],
  );
  if (label) {
    await pool.query(
      `INSERT INTO agent_status_reason_labels (customer_id, status, code, label, first_seen, last_seen)
       VALUES ($1, $2, $3, $4, $5, $5)
       ON CONFLICT (customer_id, status, code, label) DO UPDATE SET
         first_seen = LEAST(agent_status_reason_labels.first_seen, EXCLUDED.first_seen),
         last_seen = GREATEST(agent_status_reason_labels.last_seen, EXCLUDED.last_seen)`,
      [customerId, status, code, label, at],
    );
  }
}

// --- Recording -------------------------------------------------------------

export async function recordUserAvailability(customerId: string, tz: string, event: any) {
  customerTz.set(customerId, tz);
  const user = event?.data?.user;
  if (!user?.id) return;
  const raw = user.availability || {};
  const status = rawStatusOf(raw.status);
  const atMs = statusAtMs(raw);
  const { code, label } = extractReason(raw, parseStatusReason(raw));
  const displayName = user.displayName || `${user.firstName || ""} ${user.lastName || ""}`.trim() || null;
  const eventId = String(event.id || event.eventId || `${user.id}:${atMs}:${status}:${code || ""}`);
  const at = new Date(atMs);

  const ins = await pool.query(
    `INSERT INTO agent_status_log (customer_id, event_id, user_id, display_name, status, reason_code, reason_label, call_id, status_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) ON CONFLICT DO NOTHING`,
    [customerId, eventId, user.id, displayName, status, code, label, raw.callId || null, at],
  );
  if (ins.rowCount === 0) return; // duplicate delivery
  // A roster snapshot recorded for the same moment is superseded by the real event.
  await pool.query(
    "DELETE FROM agent_status_log WHERE customer_id = $1 AND user_id = $2 AND snapshot = true AND status_at = $3",
    [customerId, user.id, at],
  );
  if (code && status !== "available" && status !== "ringing") await upsertReason(customerId, status, code, label, at);

  const key = `${customerId}|${user.id}`;
  const prev = await getLastKnown(customerId, user.id);
  if (atMs > prev) lastKnown.set(key, atMs);
  markDirtyIfPast(customerId, user.id, atMs);
}

export async function recordTeamAvailability(customerId: string, tz: string, event: any) {
  customerTz.set(customerId, tz);
  const team = event?.data?.team;
  if (!team?.id) return;
  const members = (team.teamMembers || []).filter((m: any) => m?.type === "user" && m?.status === "active" && m?.id);
  const date = localDate(Date.now(), tz);

  // 1. Daily roster (written once per member per team per day).
  const rKey = `${customerId}|${team.id}|${date}`;
  let written = rosterWritten.get(rKey);
  if (!written) {
    for (const k of Array.from(rosterWritten.keys())) if (k.startsWith(`${customerId}|${team.id}|`)) rosterWritten.delete(k);
    rosterWritten.set(rKey, (written = new Map()));
  }
  for (const m of members) {
    const email = typeof m.email === "string" && m.email.trim() ? m.email.trim() : null;
    if (written.has(m.id) && (written.get(m.id) === email || !email)) continue;
    const name = m.displayName || `${m.firstName || ""} ${m.lastName || ""}`.trim() || null;
    await pool.query(
      `INSERT INTO agent_team_roster (customer_id, date, team_id, user_id, display_name, email) VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (customer_id, date, team_id, user_id) DO UPDATE SET display_name = EXCLUDED.display_name,
         email = COALESCE(EXCLUDED.email, agent_team_roster.email)`,
      [customerId, date, team.id, m.id, name, email],
    );
    written.set(m.id, email);
  }

  // 2. Snapshot: if a member's status started after the newest change we hold
  // (e.g. we missed it while restarting), record it so time isn't lost.
  for (const m of members) {
    const raw = m.availability;
    if (!raw?.status) continue;
    const atMs = statusAtMs(raw);
    const prev = await getLastKnown(customerId, m.id);
    if (atMs <= prev) continue;
    const status = rawStatusOf(raw.status);
    const { code, label } = extractReason(raw, parseStatusReason(raw));
    const name = m.displayName || `${m.firstName || ""} ${m.lastName || ""}`.trim() || null;
    await pool.query(
      `INSERT INTO agent_status_log (customer_id, event_id, user_id, display_name, status, reason_code, reason_label, call_id, status_at, snapshot)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, true) ON CONFLICT DO NOTHING`,
      [customerId, `snap:${m.id}:${atMs}`, m.id, name, status, code, label, raw.callId || null, new Date(atMs)],
    );
    if (code && status !== "available" && status !== "ringing") await upsertReason(customerId, status, code, label, new Date(atMs));
    lastKnown.set(`${customerId}|${m.id}`, atMs);
    markDirtyIfPast(customerId, m.id, atMs);
  }
}

// A user party that was dialled on the call but never connected missed the offer.
export async function recordMissedOffers(customerId: string, tz: string, event: any) {
  customerTz.set(customerId, tz);
  const call = event?.data?.call;
  if (!call?.id || call.isInternal) return;
  for (const p of call.parties || []) {
    if (p?.type !== "user" || !p.id) continue;
    const dials = Array.isArray(p.dials) ? p.dials : [];
    const connected = Array.isArray(p.connections) && p.connections.length > 0;
    if (dials.length === 0 || connected) continue;
    const d0 = dials[0];
    const ms = Number(d0?.dialTimestamp) || Date.parse(d0?.dialAt) || Date.now();
    const r = await pool.query(
      `INSERT INTO agent_missed_offers (customer_id, call_id, user_id, offered_at) VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING`,
      [customerId, call.id, p.id, new Date(ms)],
    );
    if (r.rowCount) markDirtyIfPast(customerId, p.id, ms);
  }
}

// Credit a call's sentiment to the user who handled it. `hint` comes from the
// live call record; when the call is no longer in memory the handler is looked
// up from history. Returns the user when this is the first time the call is
// recorded, or null (unknown user, or already counted).
export async function recordCallSentiment(
  customerId: string,
  tz: string,
  callId: string,
  sentiment: CallSentiment,
  hint?: { userId?: string | null; callAtMs?: number | null },
): Promise<string | null> {
  customerTz.set(customerId, tz);
  let userId = hint?.userId || null;
  let callAtMs = hint?.callAtMs || null;
  if (!userId) {
    const found = await findCallHandler(pool, customerId, callId);
    if (!found) return null;
    userId = found.userId;
    callAtMs = callAtMs || found.callAtMs;
  }
  const at = callAtMs || Date.now();
  if (!(await insertCallSentiment(pool, customerId, callId, userId, sentiment, at))) return null;
  markDirtyIfPast(customerId, userId, at);
  return userId;
}

// --- Reading ---------------------------------------------------------------

export async function getGaps(from: number, to: number): Promise<Gap[]> {
  const r = await pool.query(
    "SELECT id, started_at, last_seen FROM agent_recorder_uptime WHERE last_seen >= $1::timestamptz - interval '2 days' ORDER BY started_at",
    [new Date(from)],
  );
  const gaps: Gap[] = [];
  const rows = r.rows.map((x: any) => ({
    start: new Date(x.started_at).getTime(),
    end: x.id === uptimeId ? Date.now() : new Date(x.last_seen).getTime(),
  }));
  for (let i = 1; i < rows.length; i++) {
    const gapStart = rows[i - 1].end;
    const gapEnd = rows[i].start;
    if (gapEnd - gapStart > GAP_THRESHOLD_MS && gapEnd > from && gapStart < to) gaps.push({ start: gapStart, end: gapEnd });
  }
  return gaps;
}

function rowToStatus(x: any): StatusRow {
  return {
    eventId: x.event_id,
    statusAt: new Date(x.status_at).getTime(),
    status: rawStatusOf(x.status),
    reasonCode: x.reason_code,
    reasonLabel: x.reason_label,
    snapshot: x.snapshot,
  };
}

// Live calculation of one local day for a set of agents straight from the log.
export async function computeDayLive(customerId: string, tz: string, userIds: string[], date: string): Promise<Map<string, DayResult>> {
  const out = new Map<string, DayResult>();
  if (userIds.length === 0) return out;
  const dayStart = zonedDayStart(date, tz);
  const dayEnd = zonedDayStart(addDays(date, 1), tz);
  const now = Date.now();
  if (dayStart > now) return out;

  const [inDay, prior, missed, gaps, sentiment] = await Promise.all([
    pool.query(
      `SELECT * FROM agent_status_log WHERE customer_id = $1 AND user_id = ANY($2) AND status_at >= $3 AND status_at < $4 ORDER BY status_at, received_at`,
      [customerId, userIds, new Date(dayStart), new Date(dayEnd)],
    ),
    // Rows before midnight: the carried-over status plus enough history for a
    // rapid toggle that started before midnight (every row inside the window,
    // and the last row before it as the Available anchor).
    pool.query(
      `SELECT * FROM agent_status_log WHERE customer_id = $1 AND user_id = ANY($2) AND status_at < $3 AND status_at >= $4
       UNION ALL
       (SELECT DISTINCT ON (user_id) * FROM agent_status_log WHERE customer_id = $1 AND user_id = ANY($2) AND status_at < $4 ORDER BY user_id, status_at DESC, received_at DESC)
       ORDER BY status_at, received_at`,
      [customerId, userIds, new Date(dayStart), new Date(dayStart - rapidToggleSeconds * 1000)],
    ),
    pool.query(
      `SELECT user_id, count(*)::int AS n FROM agent_missed_offers WHERE customer_id = $1 AND user_id = ANY($2) AND offered_at >= $3 AND offered_at < $4 GROUP BY user_id`,
      [customerId, userIds, new Date(dayStart), new Date(dayEnd)],
    ),
    getGaps(dayStart, dayEnd),
    sentimentByUser(pool, customerId, userIds, dayStart, dayEnd),
  ]);

  const byUser = new Map<string, { name: string | null; rows: StatusRow[] }>();
  for (const x of prior.rows) {
    const u = byUser.get(x.user_id);
    if (u) {
      u.rows.push(rowToStatus(x));
      if (x.display_name) u.name = x.display_name;
    } else byUser.set(x.user_id, { name: x.display_name, rows: [rowToStatus(x)] });
  }
  for (const x of inDay.rows) {
    let u = byUser.get(x.user_id);
    if (!u) byUser.set(x.user_id, (u = { name: null, rows: [] }));
    u.rows.push(rowToStatus(x));
    if (x.display_name) u.name = x.display_name;
  }
  // Users with sentiment but no status rows still get a day (all "No data").
  for (const u of Array.from(sentiment.keys())) if (!byUser.has(u)) byUser.set(u, { name: null, rows: [] });
  const missedBy = new Map<string, number>(missed.rows.map((x: any) => [x.user_id, x.n]));
  const sourceOf = sourceResolver(customerId);

  for (const [userId, u] of Array.from(byUser.entries())) {
    out.set(
      userId,
      computeDay({
        userId,
        displayName: u.name || userId,
        date,
        dayStart,
        dayEnd,
        now,
        rows: u.rows,
        gaps,
        sourceOf,
        rapidToggleSeconds,
        missedOffers: missedBy.get(userId) || 0,
        sentiment: sentiment.get(userId),
      }),
    );
  }
  return out;
}

async function saveSummary(customerId: string, s: DaySummary) {
  await pool.query(
    `INSERT INTO agent_daily_summary (customer_id, user_id, date, display_name, available_s, on_call_s, busy_s, offline_s, no_data_s, reasons, rapid_toggles, changes, missed_offers, positive, neutral, negative, computed_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16, now())
     ON CONFLICT (customer_id, user_id, date) DO UPDATE SET
       display_name = EXCLUDED.display_name, available_s = EXCLUDED.available_s, on_call_s = EXCLUDED.on_call_s,
       busy_s = EXCLUDED.busy_s, offline_s = EXCLUDED.offline_s, no_data_s = EXCLUDED.no_data_s,
       reasons = EXCLUDED.reasons, rapid_toggles = EXCLUDED.rapid_toggles, changes = EXCLUDED.changes,
       missed_offers = EXCLUDED.missed_offers, positive = EXCLUDED.positive, neutral = EXCLUDED.neutral,
       negative = EXCLUDED.negative, computed_at = now()`,
    [customerId, s.userId, s.date, s.displayName, s.available, s.onCall, s.busy, s.offline, s.noData,
      JSON.stringify(s.reasons), s.rapidToggles, s.changes, s.missedOffers, s.positive, s.neutral, s.negative],
  );
}

function rowToSummary(x: any): DaySummary {
  return {
    userId: x.user_id,
    date: x.date,
    displayName: x.display_name || x.user_id,
    available: x.available_s,
    onCall: x.on_call_s,
    busy: x.busy_s,
    offline: x.offline_s,
    noData: x.no_data_s,
    reasons: x.reasons || {},
    rapidToggles: x.rapid_toggles,
    changes: x.changes,
    missedOffers: x.missed_offers,
    positive: x.positive ?? 0,
    neutral: x.neutral ?? 0,
    negative: x.negative ?? 0,
  };
}

// Summaries for agents over dates. Today and yesterday are always calculated
// live from the log; older days come from the stored daily summaries.
export async function getSummaries(customerId: string, tz: string, userIds: string[], dates: string[]): Promise<DaySummary[]> {
  if (userIds.length === 0 || dates.length === 0) return [];
  const today = localDate(Date.now(), tz);
  const yesterday = addDays(today, -1);
  const liveDates = dates.filter((d) => d >= yesterday && d <= today);
  const storedDates = dates.filter((d) => d < yesterday);
  const out: DaySummary[] = [];
  if (storedDates.length) {
    const r = await pool.query(
      "SELECT * FROM agent_daily_summary WHERE customer_id = $1 AND user_id = ANY($2) AND date = ANY($3)",
      [customerId, userIds, storedDates],
    );
    out.push(...r.rows.map(rowToSummary));
  }
  for (const d of liveDates) {
    const res = await computeDayLive(customerId, tz, userIds, d);
    for (const v of Array.from(res.values())) if (hasActivity(v.summary)) out.push(v.summary);
  }
  return out;
}

function hasActivity(s: DaySummary) {
  return s.available + s.onCall + s.busy + s.offline > 0 || s.changes > 0 || s.positive + s.neutral + s.negative > 0;
}

// --- Background jobs -------------------------------------------------------

// Store finished days: yesterday, anything in the log window not yet stored,
// and days whose marker was cleared by a late event or a settings change.
let jobsRunning = false;
export async function runSummaryJobs(customers: { id: string; timezone: string }[]) {
  if (jobsRunning) return;
  jobsRunning = true;
  try {
    await runSummaryJobsInner(customers);
  } finally {
    jobsRunning = false;
  }
}

async function runSummaryJobsInner(customers: { id: string; timezone: string }[]) {
  for (const c of customers) {
    const tz = c.timezone || "UTC";
    customerTz.set(c.id, tz);
    const today = localDate(Date.now(), tz);
    const done = await pool.query(
      "SELECT date FROM agent_summary_runs WHERE customer_id = $1 AND date >= $2",
      [c.id, addDays(today, -LOG_RETENTION_DAYS)],
    );
    const doneSet = new Set(done.rows.map((x: any) => x.date));
    for (let i = LOG_RETENTION_DAYS; i >= 1; i--) {
      const d = addDays(today, -i);
      if (doneSet.has(d)) continue;
      const dayEnd = zonedDayStart(addDays(d, 1), tz);
      const users = await pool.query(
        "SELECT DISTINCT user_id FROM agent_status_log WHERE customer_id = $1 AND status_at < $2 AND status_at >= $3",
        [c.id, new Date(dayEnd), new Date(dayEnd - LOG_KEEP_DAYS * 86400000)],
      );
      const ids = Array.from(new Set<string>([
        ...users.rows.map((x: any) => x.user_id as string),
        ...(await sentimentUsersBetween(pool, c.id, zonedDayStart(d, tz), dayEnd)),
      ]));
      // The log still covers this day, so it fully replaces what was stored.
      await pool.query("DELETE FROM agent_daily_summary WHERE customer_id = $1 AND date = $2", [c.id, d]);
      if (ids.length) {
        const res = await computeDayLive(c.id, tz, ids, d);
        for (const v of Array.from(res.values())) if (hasActivity(v.summary)) await saveSummary(c.id, v.summary);
      }
      await pool.query("INSERT INTO agent_summary_runs (customer_id, date) VALUES ($1, $2) ON CONFLICT DO NOTHING", [c.id, d]);
    }
  }

}

export async function purgeOldData() {
  await pool.query(`DELETE FROM agent_status_log WHERE status_at < now() - interval '${LOG_KEEP_DAYS} days'`);
  await pool.query(`DELETE FROM agent_missed_offers WHERE offered_at < now() - interval '${LOG_KEEP_DAYS} days'`);
  await pool.query(`DELETE FROM agent_call_sentiment WHERE call_at < now() - interval '${LOG_KEEP_DAYS} days'`);
  await pool.query(`DELETE FROM agent_recorder_uptime WHERE last_seen < now() - interval '${LOG_KEEP_DAYS} days'`);
  const cutoff = addDays(new Date().toISOString().slice(0, 10), -SUMMARY_RETENTION_DAYS);
  await pool.query("DELETE FROM agent_daily_summary WHERE date < $1", [cutoff]);
  await pool.query("DELETE FROM agent_team_roster WHERE date < $1", [cutoff]);
  await pool.query("DELETE FROM agent_summary_runs WHERE date < $1", [cutoff]);
  // Cached "latest change" times may now point at purged rows; that is fine,
  // they only stop older roster snapshots from being re-recorded.
}

// --- Reason catalogue --------------------------------------------------------

export async function getCatalogue(customerId: string): Promise<ReasonCatalogueEntry[]> {
  const [reasons, labels] = await Promise.all([
    pool.query("SELECT * FROM agent_status_reasons WHERE customer_id = $1 ORDER BY status, code", [customerId]),
    pool.query("SELECT * FROM agent_status_reason_labels WHERE customer_id = $1 ORDER BY first_seen", [customerId]),
  ]);
  const weekAgo = Date.now() - 7 * 86400000;
  return reasons.rows.map((x: any) => ({
    status: x.status,
    code: x.code,
    label: x.label || x.code,
    displayLabel: x.display_label,
    source: (x.source as ReasonSource) || defaultReasonSource(x.code),
    hidden: x.hidden,
    firstSeen: new Date(x.first_seen).toISOString(),
    lastSeen: new Date(x.last_seen).toISOString(),
    isNew: new Date(x.first_seen).getTime() > weekAgo,
    labelHistory: labels.rows
      .filter((l: any) => l.status === x.status && l.code === x.code)
      .map((l: any) => ({ label: l.label, firstSeen: new Date(l.first_seen).toISOString(), lastSeen: new Date(l.last_seen).toISOString() })),
  }));
}

export async function updateCatalogueEntry(
  customerId: string,
  status: string,
  code: string,
  patch: { displayLabel?: string | null; source?: ReasonSource | null; hidden?: boolean },
): Promise<boolean> {
  const sets: string[] = [];
  const vals: any[] = [customerId, status, code];
  if (patch.displayLabel !== undefined) {
    vals.push(patch.displayLabel && patch.displayLabel.trim() ? patch.displayLabel.trim() : null);
    sets.push(`display_label = $${vals.length}`);
  }
  if (patch.source !== undefined) {
    vals.push(patch.source);
    sets.push(`source = $${vals.length}`);
  }
  if (patch.hidden !== undefined) {
    vals.push(!!patch.hidden);
    sets.push(`hidden = $${vals.length}`);
  }
  if (!sets.length) return true;
  const r = await pool.query(
    `UPDATE agent_status_reasons SET ${sets.join(", ")} WHERE customer_id = $1 AND status = $2 AND code = $3`,
    vals,
  );
  if (patch.source !== undefined) {
    await loadSourceOverrides(customerId);
    // System/Agent affects rapid-toggle counts in stored days.
    await pool.query("DELETE FROM agent_summary_runs WHERE customer_id = $1", [customerId]);
  }
  return (r.rowCount ?? 0) > 0;
}

// --- Roster ------------------------------------------------------------------

// Latest known email per user, from the most recent roster day that has one.
export async function getRosterEmails(customerId: string, userIds: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  if (!userIds.length) return out;
  const r = await pool.query(
    `SELECT DISTINCT ON (user_id) user_id, email FROM agent_team_roster
     WHERE customer_id = $1 AND user_id = ANY($2) AND email IS NOT NULL AND email <> ''
     ORDER BY user_id, date DESC`,
    [customerId, userIds],
  );
  for (const x of r.rows) out.set(x.user_id, x.email);
  return out;
}

export interface RosterEntry {
  userId: string;
  displayName: string;
  teamIds: string[];
}

// Who was in the given teams on each date. A day with no roster recorded for a
// team (no team events that day) uses that team's most recent earlier roster.
export async function getRoster(customerId: string, teamIds: string[], dates: string[]): Promise<Map<string, Map<string, RosterEntry>>> {
  const out = new Map<string, Map<string, RosterEntry>>();
  if (!teamIds.length || !dates.length) return out;
  const from = dates[0];
  const to = dates[dates.length - 1];
  const r = await pool.query(
    `SELECT date, team_id, user_id, display_name FROM agent_team_roster
     WHERE customer_id = $1 AND team_id = ANY($2) AND date <= $3 AND date >= $4
     ORDER BY date`,
    [customerId, teamIds, to, addDays(from, -SUMMARY_RETENTION_DAYS)],
  );
  // team -> date -> members
  const byTeam = new Map<string, Map<string, { userId: string; name: string }[]>>();
  for (const x of r.rows) {
    let t = byTeam.get(x.team_id);
    if (!t) byTeam.set(x.team_id, (t = new Map()));
    let list = t.get(x.date);
    if (!list) t.set(x.date, (list = []));
    list.push({ userId: x.user_id, name: x.display_name || x.user_id });
  }
  for (const d of dates) {
    const day = new Map<string, RosterEntry>();
    for (const teamId of teamIds) {
      const t = byTeam.get(teamId);
      if (!t) continue;
      let members = t.get(d);
      if (!members) {
        let best: string | null = null;
        for (const k of Array.from(t.keys())) if (k < d && (!best || k > best)) best = k;
        members = best ? t.get(best)! : [];
      }
      for (const m of members) {
        let e = day.get(m.userId);
        if (!e) day.set(m.userId, (e = { userId: m.userId, displayName: m.name, teamIds: [] }));
        e.teamIds.push(teamId);
      }
    }
    out.set(d, day);
  }
  return out;
}

export async function getLogDisplayNames(customerId: string, userIds: string[]): Promise<Map<string, string>> {
  if (!userIds.length) return new Map();
  const r = await pool.query(
    `SELECT DISTINCT ON (user_id) user_id, display_name FROM agent_status_log
     WHERE customer_id = $1 AND user_id = ANY($2) AND display_name IS NOT NULL ORDER BY user_id, received_at DESC`,
    [customerId, userIds],
  );
  return new Map(r.rows.map((x: any) => [x.user_id, x.display_name]));
}
