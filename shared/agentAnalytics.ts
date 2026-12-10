// Shared types and constants for the agent performance reports.
//
// Time is split into four reported states. "Ringing" counts as Available, and
// a busy status whose reason is `busyOnACall` is reported as its own state
// (On a call); every other busy reason is "Busy (other)".

export type ReportState = "available" | "on_call" | "busy" | "offline" | "nodata";
export type RawStatus = "available" | "busy" | "offline";
export type ReasonSource = "system" | "agent";

export const ON_A_CALL_CODE = "busyOnACall";

// Spoke rules known to be applied automatically by the phone system. Anything
// else (including reasons an agent picks) defaults to "agent" until an admin
// says otherwise.
export const KNOWN_SYSTEM_REASON_CODES = new Set<string>([
  "busyOnACall",
  "offlineHours",
  "wrapUp",
  "wrapup",
  "busyWrapUp",
  "busyInWrapUp",
  "afterCallWork",
  "busyAfterCall",
  "doNotDisturbSchedule",
]);

export const DEFAULT_RAPID_TOGGLE_SECONDS = 60;
export const LOG_RETENTION_DAYS = 30;
export const SUMMARY_RETENTION_DAYS = 365;

export interface ReasonTotals {
  // key `${status}:${code}`; code "" = no reason given
  [key: string]: { seconds: number; count: number };
}

export interface DaySummary {
  userId: string;
  date: string;
  displayName: string;
  available: number;
  onCall: number;
  busy: number;
  offline: number;
  noData: number;
  reasons: ReasonTotals;
  rapidToggles: number;
  changes: number;
  missedOffers: number;
  // Caller sentiment on calls this agent handled that day.
  positive: number;
  neutral: number;
  negative: number;
}

export type CallSentiment = "Positive" | "Neutral" | "Negative";

export interface SentimentCounts {
  positive: number;
  neutral: number;
  negative: number;
}

export function emptySentimentCounts(): SentimentCounts {
  return { positive: 0, neutral: 0, negative: 0 };
}

export interface TimelineSegment {
  start: number;
  end: number;
  state: ReportState;
  reasonCode?: string;
  reasonLabel?: string;
}

export interface LogEntry {
  eventId: string;
  statusAt: number;
  status: RawStatus | "ringing";
  reasonCode: string | null;
  reasonLabel: string | null;
  source: ReasonSource;
  snapshot: boolean;
  duration: number | null; // seconds until next change (clipped to the day / now)
  rapidToggle: boolean;
}

export interface ReasonCatalogueEntry {
  status: RawStatus;
  code: string;
  label: string;
  displayLabel: string | null;
  source: ReasonSource;
  hidden: boolean;
  firstSeen: string;
  lastSeen: string;
  isNew: boolean;
  labelHistory: { label: string; firstSeen: string; lastSeen: string }[];
}

export function reasonKey(status: string, code: string | null | undefined): string {
  return `${status}:${code || ""}`;
}

export function defaultReasonSource(code: string | null | undefined): ReasonSource {
  return code && KNOWN_SYSTEM_REASON_CODES.has(code) ? "system" : "agent";
}
