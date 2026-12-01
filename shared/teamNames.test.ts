import { test } from "node:test";
import assert from "node:assert/strict";
import { applyStoredTeamNames, pickTeamDisplayName } from "./teamNames";
import type { TeamSummary } from "./schema";

const ID = "3f2b9c1e-0000-4000-8000-000000000001";

test("placeholder live name (equal to ID) falls back to stored name", () => {
  assert.equal(pickTeamDisplayName(ID, ID, "Customer Support Standard"), "Customer Support Standard");
});

test("empty live name falls back to stored name", () => {
  assert.equal(pickTeamDisplayName(ID, "", "Customer Support Standard"), "Customer Support Standard");
  assert.equal(pickTeamDisplayName(ID, undefined, "Customer Support Standard"), "Customer Support Standard");
});

test("a real live name (e.g. renamed in Spoke) wins over the stored name", () => {
  assert.equal(pickTeamDisplayName(ID, "Support Renamed", "Customer Support Standard"), "Support Renamed");
});

test("ID is the last resort when no name is known anywhere", () => {
  assert.equal(pickTeamDisplayName(ID, ID, undefined), ID);
  assert.equal(pickTeamDisplayName(ID, undefined, ID), ID);
});

test("applyStoredTeamNames only replaces placeholder summaries", () => {
  const base = { totalMembers: 0, totalAvailable: 0, status: "unknown", availabilitySummary: "" };
  const summaries = [
    { id: ID, displayName: ID, ...base },
    { id: "t2", displayName: "Sales", ...base },
    { id: "t3", displayName: "t3", ...base },
  ] as TeamSummary[];
  const stored = new Map([[ID, "Customer Support Standard"], ["t2", "Old Sales"]]);
  const out = applyStoredTeamNames(summaries, stored);
  assert.deepEqual(out.map((s) => s.displayName), ["Customer Support Standard", "Sales", "t3"]);
  assert.equal(out[1], summaries[1]);
});
