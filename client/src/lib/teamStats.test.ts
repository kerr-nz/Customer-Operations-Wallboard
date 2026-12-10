import test from "node:test";
import assert from "node:assert/strict";
import {
  getCapacityStatus,
  getPriorityTier,
  sortTeamRows,
  type TeamRowData,
} from "./teamStats";

function row(p: Partial<TeamRowData> & { teamName: string }): TeamRowData {
  return {
    teamId: p.teamName.toLowerCase(),
    ringing: 0, talking: 0, completed: 0, negative: 0,
    totalAvailable: 5, totalMembers: 5, callsToday: 0,
    avgWaitTime: 0, slaStatus: "ok", capacity: "ok",
    ...p,
  };
}

test("capacity is critical when ringing calls meet or exceed available agents", () => {
  assert.equal(getCapacityStatus({ ringing: 2, totalAvailable: 2, totalMembers: 5, callsToday: 2 }), "critical");
  assert.equal(getCapacityStatus({ ringing: 1, totalAvailable: 0, totalMembers: 1, callsToday: 1 }), "critical");
  assert.equal(getCapacityStatus({ ringing: 1, totalAvailable: 2, totalMembers: 5, callsToday: 1 }), "ok");
});

test("capacity is low only with no queue, 3+ members and calls today", () => {
  assert.equal(getCapacityStatus({ ringing: 0, totalAvailable: 1, totalMembers: 3, callsToday: 4 }), "low");
  assert.equal(getCapacityStatus({ ringing: 0, totalAvailable: 3, totalMembers: 20, callsToday: 4 }), "low");
  assert.equal(getCapacityStatus({ ringing: 0, totalAvailable: 4, totalMembers: 20, callsToday: 4 }), "ok");
  assert.equal(getCapacityStatus({ ringing: 0, totalAvailable: 1, totalMembers: 2, callsToday: 4 }), "ok");
  assert.equal(getCapacityStatus({ ringing: 0, totalAvailable: 0, totalMembers: 5, callsToday: 0 }), "ok");
});

test("teams with no members are never flagged", () => {
  assert.equal(getCapacityStatus({ ringing: 3, totalAvailable: 0, totalMembers: 0, callsToday: 3 }), "ok");
});

test("priority tiers follow SLA, capacity, negatives, then activity", () => {
  assert.equal(getPriorityTier(row({ teamName: "A", slaStatus: "breach" })), 1);
  assert.equal(getPriorityTier(row({ teamName: "A", capacity: "critical" })), 1);
  assert.equal(getPriorityTier(row({ teamName: "A", slaStatus: "warning" })), 2);
  assert.equal(getPriorityTier(row({ teamName: "A", capacity: "low" })), 2);
  assert.equal(getPriorityTier(row({ teamName: "A", negative: 1, callsToday: 3 })), 3);
  assert.equal(getPriorityTier(row({ teamName: "A", callsToday: 3 })), 4);
  assert.equal(getPriorityTier(row({ teamName: "A" })), 5);
  assert.equal(getPriorityTier(row({ teamName: "A", totalMembers: 0, totalAvailable: 0, negative: 2, callsToday: 2 })), 5);
});

test("priority mode sorts by tier, then A–Z; value changes inside a tier don't move rows", () => {
  const rows = [
    row({ teamName: "Zed", callsToday: 1 }),
    row({ teamName: "Bravo" }),
    row({ teamName: "Alpha", callsToday: 9, completed: 9 }),
    row({ teamName: "Mike", slaStatus: "breach" }),
    row({ teamName: "Echo", negative: 2 }),
  ];
  const names = (rs: TeamRowData[]) => rs.map((r) => r.teamName);
  assert.deepEqual(names(sortTeamRows(rows, "priority")), ["Mike", "Echo", "Alpha", "Zed", "Bravo"]);
  rows[0] = { ...rows[0], callsToday: 50, completed: 50 };
  assert.deepEqual(names(sortTeamRows(rows, "priority")), ["Mike", "Echo", "Alpha", "Zed", "Bravo"]);
  assert.deepEqual(names(sortTeamRows(rows, "az")), ["Alpha", "Bravo", "Echo", "Mike", "Zed"]);
  assert.deepEqual(names(sortTeamRows(rows, "sentiment")), ["Echo", "Alpha", "Bravo", "Mike", "Zed"]);
});

test("availability mode puts fewest available per live call first, then lowest ratio", () => {
  const rows = [
    row({ teamName: "Calm", totalAvailable: 5, totalMembers: 5 }),
    row({ teamName: "Busy", totalAvailable: 2, totalMembers: 5, ringing: 1, talking: 2 }),
    row({ teamName: "Thin", totalAvailable: 1, totalMembers: 10 }),
    row({ teamName: "Half", totalAvailable: 1, totalMembers: 2 }),
    row({ teamName: "Empty", totalAvailable: 0, totalMembers: 0 }),
  ];
  assert.deepEqual(
    sortTeamRows(rows, "availability").map((r) => r.teamName),
    ["Busy", "Empty", "Thin", "Half", "Calm"],
  );
});
