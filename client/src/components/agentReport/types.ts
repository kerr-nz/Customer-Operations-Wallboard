export interface GroupTeam {
  teamId: string;
  teamName: string;
}

/** The teams a report covers: a sub-wallboard (group) or a single team. */
export interface ReportScope {
  kind: "group" | "team";
  name: string;
  slug: string;
  teams: GroupTeam[];
}

export interface KpiSet {
  loggedIn: number;
  available: number | null;
  onCall: number | null;
  busy: number | null;
  offline: number;
}

export interface AgentRow {
  userId: string;
  displayName: string;
  /** Latest known email, for per-user Enlighten links; null when unknown. */
  email: string | null;
  teamIds: string[];
  hasActivity: boolean;
  loggedIn: number;
  available: number;
  onCall: number;
  busy: number;
  offline: number;
  noData: number;
  pctAvailable: number | null;
  pctOnCall: number | null;
  pctBusy: number | null;
  topBusyReason: { code: string; label: string; seconds: number } | null;
  rapidToggles: number;
  missedOffers: number;
  positive: number;
  neutral: number;
  negative: number;
  changes: number;
}

export interface SummaryResponse {
  group: ReportScope;
  timezone: string;
  today: string;
  logRetentionDays: number;
  summaryRetentionDays: number;
  range: { from: string; to: string; days: number };
  previous: { from: string; to: string };
  kpis: { current: KpiSet; previous: KpiSet; noData: number };
  days: { date: string; available: number; onCall: number; busy: number; offline: number; noData: number }[];
  agents: AgentRow[];
  allAgents: { userId: string; displayName: string }[];
}

export interface Segment {
  start: number;
  end: number;
  state: "available" | "on_call" | "busy" | "offline" | "nodata";
  reasonCode?: string;
  reasonLabel?: string;
}

export interface LogRow {
  eventId: string;
  statusAt: number;
  status: "available" | "busy" | "offline" | "ringing";
  reasonCode: string | null;
  reasonLabel: string | null;
  reasonName: string | null;
  source: "system" | "agent";
  snapshot: boolean;
  duration: number | null;
  rapidToggle: boolean;
}

export interface DayResponse {
  userId: string;
  displayName: string;
  teams: GroupTeam[];
  date: string;
  dayStart: number;
  dayEnd: number;
  now: number;
  today: string;
  timezone: string;
  inLogWindow: boolean;
  logRetentionDays: number;
  rapidToggleSeconds: number;
  summary: {
    available: number;
    onCall: number;
    busy: number;
    offline: number;
    noData: number;
    rapidToggles: number;
    changes: number;
    missedOffers: number;
  } | null;
  segments: Segment[];
  log: LogRow[];
  reasons: { status: string; code: string; label: string; source: "system" | "agent" | null; seconds: number; count: number }[];
}

export interface ReasonRow {
  code: string;
  label: string;
  source: "system" | "agent" | null;
  seconds: number;
  count: number;
  avgSeconds: number | null;
  agents: number;
}

export interface ReasonsResponse {
  group: ReportScope;
  range: { from: string; to: string; days: number };
  today: string;
  agentCount: number;
  onCall: { seconds: number; count: number };
  busy: ReasonRow[];
  offline: ReasonRow[];
  byTeam: { teamId: string; teamName: string; reasons: { code: string; label: string; seconds: number }[] }[];
}

export interface CatalogueEntry {
  status: "available" | "busy" | "offline";
  code: string;
  label: string;
  displayLabel: string | null;
  source: "system" | "agent";
  hidden: boolean;
  firstSeen: string;
  lastSeen: string;
  isNew: boolean;
  labelHistory: { label: string; firstSeen: string; lastSeen: string }[];
}
