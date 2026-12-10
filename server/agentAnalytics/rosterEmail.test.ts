// Agent emails on the daily team roster, which power per-person Enlighten
// links. Runs against the real dev database (DATABASE_URL) under a throwaway
// customer id that is removed after.
import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import pg from "pg";
import { AGENT_ANALYTICS_SCHEMA } from "./schema";
import { addDays, localDate } from "./compute";
import { getRosterEmails, recordTeamAvailability, useAgentAnalyticsPoolForTests } from "./store";

const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 2 });
const CUST = `zz-test-roster-email-${process.pid}-${Date.now()}`;
const TZ = "UTC";

function teamEvent(teamId: string, members: { id: string; email?: string | null }[]) {
  return {
    id: `ev-${teamId}-${Math.random()}`,
    data: {
      team: {
        id: teamId,
        teamMembers: members.map((m) => ({
          id: m.id,
          type: "user",
          status: "active",
          displayName: `Name ${m.id}`,
          ...(m.email !== undefined ? { email: m.email } : {}),
        })),
      },
    },
  };
}

async function rosterEmail(teamId: string, userId: string): Promise<string | null> {
  const r = await pool.query(
    "SELECT email FROM agent_team_roster WHERE customer_id = $1 AND team_id = $2 AND user_id = $3 AND date = $4",
    [CUST, teamId, userId, localDate(Date.now(), TZ)],
  );
  assert.equal(r.rowCount, 1, `expected one roster row for ${userId}`);
  return r.rows[0].email;
}

async function cleanup() {
  await pool.query("DELETE FROM agent_team_roster WHERE customer_id = $1", [CUST]);
  await pool.query("DELETE FROM agent_status_log WHERE customer_id = $1", [CUST]);
}

before(async () => {
  for (const stmt of AGENT_ANALYTICS_SCHEMA) await pool.query(stmt);
  useAgentAnalyticsPoolForTests(pool);
  await cleanup();
});

after(async () => {
  await cleanup();
  await pool.end();
});

test("a team availability event saves each member's email on the roster", async () => {
  await recordTeamAvailability(CUST, TZ, teamEvent("t1", [
    { id: "alice", email: "alice@example.com" },
    { id: "bob", email: "  bob@example.com " },
  ]));
  assert.equal(await rosterEmail("t1", "alice"), "alice@example.com");
  assert.equal(await rosterEmail("t1", "bob"), "bob@example.com");
});

test("a later email change updates the roster", async () => {
  await recordTeamAvailability(CUST, TZ, teamEvent("t1", [{ id: "alice", email: "alice.new@example.com" }]));
  assert.equal(await rosterEmail("t1", "alice"), "alice.new@example.com");
  const emails = await getRosterEmails(CUST, ["alice"]);
  assert.equal(emails.get("alice"), "alice.new@example.com");
});

test("a missing or blank email never wipes a known one", async () => {
  await recordTeamAvailability(CUST, TZ, teamEvent("t1", [{ id: "bob" }]));
  assert.equal(await rosterEmail("t1", "bob"), "bob@example.com");
  await recordTeamAvailability(CUST, TZ, teamEvent("t1", [{ id: "bob", email: "" }]));
  assert.equal(await rosterEmail("t1", "bob"), "bob@example.com");
  await recordTeamAvailability(CUST, TZ, teamEvent("t1", [{ id: "bob", email: null }]));
  assert.equal(await rosterEmail("t1", "bob"), "bob@example.com");
});

test("a member first seen without an email gets it once it arrives", async () => {
  await recordTeamAvailability(CUST, TZ, teamEvent("t2", [{ id: "carol" }]));
  assert.equal(await rosterEmail("t2", "carol"), null);
  await recordTeamAvailability(CUST, TZ, teamEvent("t2", [{ id: "carol", email: "carol@example.com" }]));
  assert.equal(await rosterEmail("t2", "carol"), "carol@example.com");
  assert.equal((await getRosterEmails(CUST, ["carol"])).get("carol"), "carol@example.com");
});

test("the report reads the newest known email per user", async () => {
  const today = localDate(Date.now(), TZ);
  const rows: [string, string, string, string | null][] = [
    // dave: older day has an old address, newer day a new one.
    [addDays(today, -10), "t3", "dave", "dave.old@example.com"],
    [addDays(today, -2), "t3", "dave", "dave.new@example.com"],
    // erin: newest day has no email; fall back to the newest known one.
    [addDays(today, -5), "t3", "erin", "erin@example.com"],
    [addDays(today, -1), "t3", "erin", null],
    // frank: never had an email.
    [addDays(today, -1), "t3", "frank", null],
  ];
  for (const [date, teamId, userId, email] of rows) {
    await pool.query(
      "INSERT INTO agent_team_roster (customer_id, date, team_id, user_id, display_name, email) VALUES ($1, $2, $3, $4, $4, $5)",
      [CUST, date, teamId, userId, email],
    );
  }
  const emails = await getRosterEmails(CUST, ["dave", "erin", "frank", "nobody"]);
  assert.equal(emails.get("dave"), "dave.new@example.com");
  assert.equal(emails.get("erin"), "erin@example.com");
  assert.equal(emails.has("frank"), false);
  assert.equal(emails.has("nobody"), false);
  // Only the requested users come back.
  assert.equal((await getRosterEmails(CUST, ["dave"])).size, 1);
  assert.equal((await getRosterEmails(CUST, [])).size, 0);
});
