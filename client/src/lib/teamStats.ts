import type { DailyStats, TeamStats } from "@shared/schema";

export const EMPTY_STATS: DailyStats = {
  total: 0, active: 0, inbound: 0, outbound: 0,
  answered: 0, missed: 0, inboundAnswered: 0, outboundAnswered: 0,
  positive: 0, neutral: 0, negative: 0, totalDuration: 0,
  inboundTotalDuration: 0, inboundDurationCount: 0, avgCallDurationInbound: 0,
  outboundTotalDuration: 0, outboundDurationCount: 0, avgCallDurationOutbound: 0,
};

export const EMPTY_TEAM_STATS: TeamStats = {
  total: 0, active: 0, ringing: 0, talking: 0, inbound: 0, outbound: 0,
  answered: 0, missed: 0, inboundAnswered: 0, outboundAnswered: 0,
  totalDuration: 0, totalWaitTime: 0, answeredWithWait: 0, liveWaitAvg: 0,
  inboundTotalDuration: 0, inboundDurationCount: 0, avgCallDurationInbound: 0,
  outboundTotalDuration: 0, outboundDurationCount: 0, avgCallDurationOutbound: 0,
};

export function aggregateTeamStats(teamIds: string[], statsMap: Record<string, TeamStats>): DailyStats {
  const s: DailyStats = { ...EMPTY_STATS, ringing: 0 };
  for (const tid of teamIds) {
    const ts = statsMap[tid];
    if (!ts) continue;
    s.total += ts.total;
    s.active += ts.active;
    s.ringing! += ts.ringing;
    s.inbound += ts.inbound;
    s.outbound += ts.outbound;
    s.answered += ts.answered;
    s.missed += ts.missed;
    s.inboundAnswered += ts.inboundAnswered;
    s.outboundAnswered += ts.outboundAnswered;
    s.totalDuration += ts.totalDuration;
    s.inboundTotalDuration += ts.inboundTotalDuration ?? 0;
    s.inboundDurationCount += ts.inboundDurationCount ?? 0;
    s.outboundTotalDuration += ts.outboundTotalDuration ?? 0;
    s.outboundDurationCount += ts.outboundDurationCount ?? 0;
  }
  s.avgCallDurationInbound =
    s.inboundDurationCount > 0 ? Math.round(s.inboundTotalDuration / s.inboundDurationCount) : 0;
  s.avgCallDurationOutbound =
    s.outboundDurationCount > 0 ? Math.round(s.outboundTotalDuration / s.outboundDurationCount) : 0;
  return s;
}

// Completed = calls the team finished today (no longer live). This equals
// total minus all live calls (ringing + talking), i.e. completed + missed.
export function getTeamCompleted(ts: Pick<TeamStats, "total" | "active"> | undefined): number {
  if (!ts) return 0;
  return Math.max(0, ts.total - ts.active);
}

export function getTeamAvgWaitTime(ts: Pick<TeamStats, "totalWaitTime" | "answeredWithWait"> & { liveWaitAvg?: number } | undefined): number {
  if (!ts) return 0;
  if (ts.answeredWithWait > 0) return Math.round(ts.totalWaitTime / ts.answeredWithWait);
  return ts.liveWaitAvg ?? 0;
}

export type SlaStatus = "ok" | "warning" | "breach";

export function getSlaStatus(avgWaitTime: number, slaSeconds: number | null): SlaStatus {
  if (slaSeconds === null || slaSeconds <= 0) return "ok";
  if (avgWaitTime >= slaSeconds) return "breach";
  if (avgWaitTime >= slaSeconds * 0.8) return "warning";
  return "ok";
}

export function formatWaitTime(seconds: number): string {
  if (seconds === 0) return "0s";
  if (seconds < 60) return `${seconds}s`;
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return secs > 0 ? `${mins}m ${secs}s` : `${mins}m`;
}

export function slaCardClass(status: SlaStatus): string {
  switch (status) {
    case "breach":
      return "border-l-[3px] border-l-red-500 bg-red-500/5";
    case "warning":
      return "border-l-[3px] border-l-amber-500 bg-amber-500/5";
    default:
      return "";
  }
}

// --- Team rows: capacity, priority and sort modes ---------------------------

// Low capacity: available agents at or below this count...
export const CAPACITY_LOW_MAX_AVAILABLE = 1;
// ...or below this share of the team's members.
export const CAPACITY_LOW_MIN_RATIO = 0.2;
// Low capacity only applies to teams with at least this many members.
export const CAPACITY_LOW_MIN_MEMBERS = 3;

export type CapacityStatus = "ok" | "low" | "critical";

export interface CapacityInput {
  ringing: number;
  totalAvailable: number;
  totalMembers: number;
  // Calls the team has had today (live + finished).
  callsToday: number;
}

export function getCapacityStatus(t: CapacityInput): CapacityStatus {
  if (t.totalMembers <= 0) return "ok";
  if (t.ringing > 0 && t.ringing >= t.totalAvailable) return "critical";
  if (
    t.ringing === 0 &&
    t.totalMembers >= CAPACITY_LOW_MIN_MEMBERS &&
    t.callsToday > 0 &&
    (t.totalAvailable <= CAPACITY_LOW_MAX_AVAILABLE || t.totalAvailable / t.totalMembers < CAPACITY_LOW_MIN_RATIO)
  ) {
    return "low";
  }
  return "ok";
}

export function capacityReason(t: CapacityInput, status: CapacityStatus): string | null {
  if (status === "critical") {
    if (t.totalAvailable === 0) return `Critical capacity — ${t.ringing} ringing, no agents available`;
    return `Critical capacity — ${t.ringing} ringing, only ${t.totalAvailable} available`;
  }
  if (status === "low") {
    return `Low capacity — only ${t.totalAvailable} of ${t.totalMembers} agents available`;
  }
  return null;
}

export interface TeamRowData extends CapacityInput {
  teamId: string;
  teamName: string;
  talking: number;
  completed: number;
  negative: number;
  avgWaitTime: number;
  slaStatus: SlaStatus;
  capacity: CapacityStatus;
}

export function buildTeamRow(input: {
  teamId: string;
  teamName: string;
  summary?: { totalAvailable: number; totalMembers: number };
  stats?: TeamStats;
  slaAnswerSeconds: number | null;
  negative?: number;
}): TeamRowData {
  const ts = input.stats;
  const avgWaitTime = getTeamAvgWaitTime(ts);
  const base: CapacityInput = {
    ringing: ts?.ringing ?? 0,
    totalAvailable: input.summary?.totalAvailable ?? 0,
    totalMembers: input.summary?.totalMembers ?? 0,
    callsToday: ts?.total ?? 0,
  };
  return {
    ...base,
    teamId: input.teamId,
    teamName: input.teamName,
    talking: ts?.talking ?? 0,
    completed: getTeamCompleted(ts),
    negative: input.negative ?? 0,
    avgWaitTime,
    slaStatus: getSlaStatus(avgWaitTime, input.slaAnswerSeconds),
    capacity: getCapacityStatus(base),
  };
}

// Priority tiers, most urgent first:
// 1 SLA breach or critical capacity, 2 SLA warning or low capacity,
// 3 has negative calls, 4 has had calls today, 5 idle or no members.
export function getPriorityTier(t: TeamRowData): 1 | 2 | 3 | 4 | 5 {
  if (t.slaStatus === "breach" || t.capacity === "critical") return 1;
  if (t.slaStatus === "warning" || t.capacity === "low") return 2;
  if (t.totalMembers <= 0) return 5;
  if (t.negative > 0) return 3;
  if (t.callsToday > 0) return 4;
  return 5;
}

export type TeamSortMode = "priority" | "az" | "availability" | "sentiment";
export const TEAM_SORT_MODES: TeamSortMode[] = ["priority", "az", "availability", "sentiment"];
export const DEFAULT_TEAM_SORT_MODE: TeamSortMode = "priority";

const byName = (a: TeamRowData, b: TeamRowData) =>
  a.teamName.localeCompare(b.teamName) || a.teamId.localeCompare(b.teamId);

// Available agents per member; teams with no members sort last.
const availRatio = (t: TeamRowData) => (t.totalMembers > 0 ? t.totalAvailable / t.totalMembers : Infinity);

export const TEAM_SORT_COMPARATORS: Record<TeamSortMode, (a: TeamRowData, b: TeamRowData) => number> = {
  // Within a tier rows are A–Z, so a row only moves when a tier changes.
  priority: (a, b) => getPriorityTier(a) - getPriorityTier(b) || byName(a, b),
  az: byName,
  availability: (a, b) =>
    (a.totalAvailable - (a.ringing + a.talking)) - (b.totalAvailable - (b.ringing + b.talking)) ||
    availRatio(a) - availRatio(b) ||
    byName(a, b),
  sentiment: (a, b) => b.negative - a.negative || byName(a, b),
};

export function sortTeamRows(rows: TeamRowData[], mode: TeamSortMode): TeamRowData[] {
  return [...rows].sort(TEAM_SORT_COMPARATORS[mode]);
}
