import test from "node:test";
import assert from "node:assert/strict";
import { buildReportUrl, parseReportView, upgradeLegacyQuery } from "./agentReportUrl";

const BASE = "/acme/group/sales/agents";

test("bare report URL is the team summary, last 7 days, no filters", () => {
  const v = parseReportView("", "");
  assert.equal(v.tab, "summary");
  assert.equal(v.preset, "last7");
  assert.equal(buildReportUrl(BASE, v), BASE);
});

test("filters, range and sort round-trip through the URL", () => {
  const url = "?range=month&team=t1&agent=u1&status=busy&sort=-pctBusy";
  const v = parseReportView("", url);
  assert.deepEqual(
    { preset: v.preset, team: v.team, agent: v.agent, status: v.status, sort: v.sort },
    { preset: "month", team: "t1", agent: "u1", status: "busy", sort: "-pctBusy" },
  );
  assert.equal(buildReportUrl(BASE, v), `${BASE}${url}`);
});

test("custom range uses from/to and swaps reversed dates", () => {
  const v = parseReportView("", "?from=2026-11-20&to=2026-11-01");
  assert.equal(v.preset, "custom");
  assert.equal(v.from, "2026-11-01");
  assert.equal(v.to, "2026-11-20");
  assert.equal(buildReportUrl(BASE, v), `${BASE}?from=2026-11-01&to=2026-11-20`);
});

test("reasons tab and agent day live in the path", () => {
  assert.equal(parseReportView("reasons", "").tab, "reasons");
  const day = parseReportView("agent/abc-123", "?date=2026-11-30&range=week");
  assert.equal(day.tab, "day");
  assert.equal(day.userId, "abc-123");
  assert.equal(day.date, "2026-11-30");
  assert.equal(buildReportUrl(BASE, day), `${BASE}/agent/abc-123?range=week&date=2026-11-30`);
  // Leaving the day drops the date but keeps the shared filters.
  assert.equal(buildReportUrl(BASE, { ...day, tab: "summary" }), `${BASE}?range=week`);
});

test("junk values fall back to defaults", () => {
  const v = parseReportView("nonsense", "?range=forever&date=yesterday&from=2026-01-01");
  assert.equal(v.tab, "summary");
  assert.equal(v.preset, "last7");
  assert.equal(v.date, null);
});

test("old ?tab=day&agent= links are upgraded", () => {
  assert.deepEqual(upgradeLegacyQuery("?tab=day&agent=u9&date=2026-11-02"), {
    subpath: "agent/u9",
    search: "date=2026-11-02",
  });
  assert.deepEqual(upgradeLegacyQuery("?tab=reasons"), { subpath: "reasons", search: "" });
  assert.equal(upgradeLegacyQuery("?range=week"), null);
});
