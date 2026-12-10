// Per-user caller sentiment. Each analysed call is credited to the user who
// handled it (one row per call in agent_call_sentiment). Team and group
// wallboards add up today's counts for the users on that board.
//
// Functions take the pool explicitly so they can be tested against the
// database without starting the rest of the agent analytics recorder.

import type pg from "pg";
import { emptySentimentCounts, type CallSentiment, type SentimentCounts } from "@shared/agentAnalytics";
import { addDays, zonedDayStart } from "./compute";

export function addSentiment(c: SentimentCounts, s: string, n = 1) {
  if (s === "Positive") c.positive += n;
  else if (s === "Negative") c.negative += n;
  else if (s === "Neutral") c.neutral += n;
}

// Store a call's sentiment for its user. Returns true only the first time a
// call is recorded, so repeated or retried events count once.
export async function insertCallSentiment(
  pool: pg.Pool,
  customerId: string,
  callId: string,
  userId: string,
  sentiment: CallSentiment,
  callAtMs: number,
): Promise<boolean> {
  const r = await pool.query(
    `INSERT INTO agent_call_sentiment (customer_id, call_id, user_id, sentiment, call_at)
     VALUES ($1, $2, $3, $4, $5) ON CONFLICT DO NOTHING`,
    [customerId, callId, userId, sentiment, new Date(callAtMs)],
  );
  return (r.rowCount ?? 0) > 0;
}

// Who handled a call that is no longer in memory (e.g. after a restart):
// the agent's "on a call" status row for that call, else the saved ticker row.
export async function findCallHandler(
  pool: pg.Pool,
  customerId: string,
  callId: string,
): Promise<{ userId: string; callAtMs: number } | null> {
  const s = await pool.query(
    `SELECT user_id, status_at FROM agent_status_log
     WHERE customer_id = $1 AND call_id = $2 AND status = 'busy' ORDER BY status_at LIMIT 1`,
    [customerId, callId],
  );
  if (s.rows.length) return { userId: s.rows[0].user_id, callAtMs: new Date(s.rows[0].status_at).getTime() };
  const t = await pool.query(
    `SELECT call->>'agentId' AS agent_id, (call->>'timestamp')::bigint AS ts FROM team_recent_calls
     WHERE customer_id = $1 AND call_id = $2 AND call->>'agentId' IS NOT NULL LIMIT 1`,
    [customerId, callId],
  );
  if (t.rows.length && t.rows[0].agent_id) {
    const ts = Number(t.rows[0].ts);
    return { userId: t.rows[0].agent_id, callAtMs: Number.isFinite(ts) && ts > 0 ? ts : Date.now() };
  }
  return null;
}

// Sentiment counts per user for calls in [fromMs, toMs).
export async function sentimentByUser(
  pool: pg.Pool,
  customerId: string,
  userIds: string[],
  fromMs: number,
  toMs: number,
): Promise<Map<string, SentimentCounts>> {
  const out = new Map<string, SentimentCounts>();
  if (!userIds.length) return out;
  const r = await pool.query(
    `SELECT user_id, sentiment, count(*)::int AS n FROM agent_call_sentiment
     WHERE customer_id = $1 AND user_id = ANY($2) AND call_at >= $3 AND call_at < $4
     GROUP BY user_id, sentiment`,
    [customerId, userIds, new Date(fromMs), new Date(toMs)],
  );
  for (const x of r.rows) {
    let c = out.get(x.user_id);
    if (!c) out.set(x.user_id, (c = emptySentimentCounts()));
    addSentiment(c, x.sentiment, x.n);
  }
  return out;
}

// Users on a board, each counted once even when they are in several teams.
export function uniqueBoardUsers(memberLists: Iterable<Iterable<string>>): string[] {
  const set = new Set<string>();
  for (const list of Array.from(memberLists)) for (const u of Array.from(list)) set.add(u);
  return Array.from(set);
}

// Per team: total negative calls by the team's members. A user on several
// teams counts toward each, and their calls on other teams count too.
export function negativeByTeam(
  membersByTeam: Map<string, Iterable<string>>,
  byUser: Map<string, SentimentCounts>,
): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [teamId, members] of Array.from(membersByTeam.entries())) {
    let n = 0;
    for (const u of Array.from(new Set(members))) n += byUser.get(u)?.negative ?? 0;
    out[teamId] = n;
  }
  return out;
}

// Total and per-user sentiment for the given users on one business day (customer timezone).
export async function boardSentimentForDay(
  pool: pg.Pool,
  customerId: string,
  userIds: string[],
  date: string,
  tz: string,
): Promise<{ total: SentimentCounts; byUser: Map<string, SentimentCounts> }> {
  const total = emptySentimentCounts();
  const unique = uniqueBoardUsers([userIds]);
  const byUser = await sentimentByUser(pool, customerId, unique, zonedDayStart(date, tz), zonedDayStart(addDays(date, 1), tz));
  for (const c of Array.from(byUser.values())) {
    total.positive += c.positive;
    total.neutral += c.neutral;
    total.negative += c.negative;
  }
  return { total, byUser };
}

// Users with any sentiment in [fromMs, toMs) (for the nightly summary job).
export async function sentimentUsersBetween(pool: pg.Pool, customerId: string, fromMs: number, toMs: number): Promise<string[]> {
  const r = await pool.query(
    "SELECT DISTINCT user_id FROM agent_call_sentiment WHERE customer_id = $1 AND call_at >= $2 AND call_at < $3",
    [customerId, new Date(fromMs), new Date(toMs)],
  );
  return r.rows.map((x: any) => x.user_id);
}
