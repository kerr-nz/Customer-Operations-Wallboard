// Per-user sentiment storage and board totals. Runs against the real dev
// database (DATABASE_URL) under a throwaway customer id that is removed after.
import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import pg from "pg";
import { AGENT_ANALYTICS_SCHEMA } from "./schema";
import { addDays, zonedDayStart } from "./compute";
import {
  boardSentimentForDay,
  findCallHandler,
  insertCallSentiment,
  negativeByTeam,
  sentimentByUser,
  uniqueBoardUsers,
} from "./sentiment";

const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 2 });
const CUST = `zz-test-sentiment-${process.pid}-${Date.now()}`;
const TZ = "Pacific/Auckland";
const DAY = "2026-11-24";
const START = zonedDayStart(DAY, TZ);
const END = zonedDayStart(addDays(DAY, 1), TZ);
const H = 3600_000;

async function cleanup() {
  await pool.query("DELETE FROM agent_call_sentiment WHERE customer_id = $1", [CUST]);
  await pool.query("DELETE FROM agent_status_log WHERE customer_id = $1", [CUST]);
}

before(async () => {
  for (const stmt of AGENT_ANALYTICS_SCHEMA) await pool.query(stmt);
  await cleanup();
});

after(async () => {
  await cleanup();
  await pool.end();
});

test("each call's sentiment lands in the right bucket for its user", async () => {
  await insertCallSentiment(pool, CUST, "b1", "alice", "Positive", START + 9 * H);
  await insertCallSentiment(pool, CUST, "b2", "alice", "Negative", START + 10 * H);
  await insertCallSentiment(pool, CUST, "b3", "alice", "Positive", START + 11 * H);
  await insertCallSentiment(pool, CUST, "b4", "bob", "Neutral", START + 12 * H);
  const m = await sentimentByUser(pool, CUST, ["alice", "bob"], START, END);
  assert.deepEqual(m.get("alice"), { positive: 2, neutral: 0, negative: 1 });
  assert.deepEqual(m.get("bob"), { positive: 0, neutral: 1, negative: 0 });
});

test("a repeated sentiment event for the same call counts once", async () => {
  assert.equal(await insertCallSentiment(pool, CUST, "dup1", "carol", "Positive", START + 9 * H), true);
  assert.equal(await insertCallSentiment(pool, CUST, "dup1", "carol", "Positive", START + 9 * H), false);
  // Even a retry with a different value or user doesn't add a second count.
  assert.equal(await insertCallSentiment(pool, CUST, "dup1", "dave", "Negative", START + 9 * H), false);
  const m = await sentimentByUser(pool, CUST, ["carol", "dave"], START, END);
  assert.deepEqual(m.get("carol"), { positive: 1, neutral: 0, negative: 0 });
  assert.equal(m.has("dave"), false);
});

test("a call with no known user is not credited to anyone", async () => {
  assert.equal(await findCallHandler(pool, CUST, "nobody-call"), null);
});

test("a call no longer in memory is credited to the agent who was on it", async () => {
  await pool.query(
    `INSERT INTO agent_status_log (customer_id, event_id, user_id, status, reason_code, call_id, status_at)
     VALUES ($1, 'ev1', 'erin', 'busy', 'busyOnACall', 'live-call', $2)`,
    [CUST, new Date(START + 14 * H)],
  );
  assert.deepEqual(await findCallHandler(pool, CUST, "live-call"), { userId: "erin", callAtMs: START + 14 * H });
});

test("a group board counts a user in two of its teams once", async () => {
  await insertCallSentiment(pool, CUST, "g1", "gina", "Positive", START + 9 * H);
  await insertCallSentiment(pool, CUST, "g2", "hank", "Negative", START + 9 * H);
  const teamA = ["gina", "hank"];
  const teamB = ["gina"];
  const users = uniqueBoardUsers([teamA, teamB]);
  assert.deepEqual(users.sort(), ["gina", "hank"]);
  const { total, byUser } = await boardSentimentForDay(pool, CUST, [...teamA, ...teamB], DAY, TZ);
  assert.deepEqual(total, { positive: 1, neutral: 0, negative: 1 });
  assert.deepEqual(byUser.get("gina"), { positive: 1, neutral: 0, negative: 0 });
  assert.deepEqual(byUser.get("hank"), { positive: 0, neutral: 0, negative: 1 });
});

test("the business day follows the customer's time zone", async () => {
  await insertCallSentiment(pool, CUST, "d-before", "ivy", "Positive", START - 1); // 23:59:59 the day before
  await insertCallSentiment(pool, CUST, "d-first", "ivy", "Neutral", START); // midnight
  await insertCallSentiment(pool, CUST, "d-last", "ivy", "Negative", END - 1);
  await insertCallSentiment(pool, CUST, "d-after", "ivy", "Positive", END);
  assert.deepEqual((await boardSentimentForDay(pool, CUST, ["ivy"], DAY, TZ)).total, { positive: 0, neutral: 1, negative: 1 });
  assert.deepEqual((await boardSentimentForDay(pool, CUST, ["ivy"], addDays(DAY, -1), TZ)).total, { positive: 1, neutral: 0, negative: 0 });
  // In UTC the same calls fall on different days.
  const utc = (await boardSentimentForDay(pool, CUST, ["ivy"], DAY, "UTC")).total;
  assert.notDeepEqual(utc, { positive: 0, neutral: 1, negative: 1 });
});

test("team negative counts include members' negative calls on other teams", () => {
  const byUser = new Map([
    ["ivy", { positive: 0, neutral: 0, negative: 2 }],
    ["jon", { positive: 3, neutral: 0, negative: 1 }],
  ]);
  const members = new Map<string, string[]>([
    ["sales", ["ivy", "jon", "ivy"]],
    ["support", ["jon"]],
    ["empty", []],
  ]);
  assert.deepEqual(negativeByTeam(members, byUser), { sales: 3, support: 1, empty: 0 });
});
