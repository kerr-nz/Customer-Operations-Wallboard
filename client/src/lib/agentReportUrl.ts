// The agent performance report keeps everything you can click — tab, date
// range, filters, sort, and the agent/day you drilled into — in the URL, so
// any view can be shared and the browser's Back steps through your clicks.
//
//   …/agents                         Team summary
//   …/agents/reasons                 Reasons
//   …/agents/agent/<userId>          One agent's day
//
// Query: range=today|yesterday|week|month (Last 7 days is the default and is
// left out), from+to for a custom range, team, agent, status, sort
// (e.g. -pctBusy), and date (YYYY-MM-DD, agent day only; today if absent).
// Defaults are always left out so URLs stay short.

import type { Preset } from "./agentReport";

export type ReportTab = "summary" | "reasons" | "day";

export interface ReportView {
  tab: ReportTab;
  /** Agent day: whose day. */
  userId: string | null;
  /** Agent day: which day; null means today. */
  date: string | null;
  preset: Preset;
  /** Custom range; only used when preset is "custom". */
  from: string;
  to: string;
  team: string;
  agent: string;
  status: string;
  /** Summary sort, e.g. "displayName" or "-pctBusy"; "" is the default. */
  sort: string;
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const NAMED_PRESETS: Preset[] = ["today", "yesterday", "week", "last7", "month"];
export const DEFAULT_PRESET: Preset = "last7";

export function parseReportView(subpath: string, search: string): ReportView {
  const q = new URLSearchParams(search);
  const parts = subpath.replace(/^\/+|\/+$/g, "").split("/").filter(Boolean);

  let tab: ReportTab = "summary";
  let userId: string | null = null;
  if (parts[0] === "reasons") tab = "reasons";
  else if (parts[0] === "agent" && parts[1]) {
    tab = "day";
    userId = safeDecode(parts[1]);
  } else if (parts[0] === "agent") tab = "day";

  const from = q.get("from") || "";
  const to = q.get("to") || "";
  const rangeParam = q.get("range") as Preset | null;
  let preset: Preset = DEFAULT_PRESET;
  if (DATE_RE.test(from) && DATE_RE.test(to)) preset = "custom";
  else if (rangeParam && NAMED_PRESETS.includes(rangeParam)) preset = rangeParam;

  const date = q.get("date");
  return {
    tab,
    userId,
    date: date && DATE_RE.test(date) ? date : null,
    preset,
    from: preset === "custom" ? (from <= to ? from : to) : "",
    to: preset === "custom" ? (from <= to ? to : from) : "",
    team: q.get("team") || "",
    agent: q.get("agent") || "",
    status: q.get("status") || "",
    sort: q.get("sort") || "",
  };
}

export function buildReportUrl(basePath: string, v: ReportView): string {
  let path = basePath;
  if (v.tab === "reasons") path += "/reasons";
  else if (v.tab === "day" && v.userId) path += `/agent/${encodeURIComponent(v.userId)}`;

  const q = new URLSearchParams();
  if (v.preset === "custom" && v.from && v.to) {
    q.set("from", v.from);
    q.set("to", v.to);
  } else if (v.preset !== DEFAULT_PRESET && v.preset !== "custom") {
    q.set("range", v.preset);
  }
  if (v.team) q.set("team", v.team);
  if (v.agent) q.set("agent", v.agent);
  if (v.status && v.status !== "all") q.set("status", v.status);
  if (v.sort) q.set("sort", v.sort);
  if (v.tab === "day" && v.date) q.set("date", v.date);
  const qs = q.toString();
  return qs ? `${path}?${qs}` : path;
}

/** Old deep links used ?tab=day&agent=<id>&date=…; map them onto the new shape. */
export function upgradeLegacyQuery(search: string): { subpath: string; search: string } | null {
  const q = new URLSearchParams(search);
  const tab = q.get("tab");
  if (!tab) return null;
  q.delete("tab");
  if (tab === "reasons") return { subpath: "reasons", search: q.toString() };
  if (tab === "day") {
    const agent = q.get("agent");
    q.delete("agent");
    return { subpath: agent ? `agent/${encodeURIComponent(agent)}` : "agent", search: q.toString() };
  }
  return { subpath: "", search: q.toString() };
}

function safeDecode(s: string): string {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}
