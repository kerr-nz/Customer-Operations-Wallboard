// Enlighten (the AI platform) deep links from the wallboard.
// Admins store only the base address; the explore path and filters are built here.

export const ENLIGHTEN_SETTING_KEY = "enlighten_base_url";
export const DEFAULT_ENLIGHTEN_BASE_URL = "https://artifact.youspoke.app";

export type EnlightenSentiment = "positive" | "negative";

/** Returns the normalized base URL, or null when the value is not a valid http(s) URL. */
export function normalizeEnlightenBaseUrl(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    return null;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return null;
  if (!url.hostname) return null;
  return trimmed.replace(/\/+$/, "");
}

/** "today", or an exact inclusive date range (YYYY-MM-DD) sent as Enlighten's custom range. */
export type EnlightenTimeRange = "today" | { from: string; to: string };

export interface EnlightenExploreOptions {
  /** Limit to one user's calls. */
  userEmail?: string | null;
  /** Defaults to "today". */
  timeRange?: EnlightenTimeRange;
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** Enlighten's time_range value: "today" or "custom:YYYY-MM-DD:YYYY-MM-DD". Null for invalid dates. */
export function enlightenTimeRangeParam(range: EnlightenTimeRange): string | null {
  if (range === "today") return "today";
  if (!DATE_RE.test(range.from) || !DATE_RE.test(range.to) || range.from > range.to) return null;
  return `custom:${range.from}:${range.to}`;
}

/**
 * Builds the Enlighten explore link for calls with the given sentiment,
 * optionally for a single user and a time range (default: today). Returns
 * null when the base address, time range, or a supplied email is unusable.
 */
export function buildEnlightenExploreUrl(
  baseUrl: string,
  sentiment: EnlightenSentiment,
  options: EnlightenExploreOptions = {},
): string | null {
  const base = normalizeEnlightenBaseUrl(baseUrl);
  if (!base) return null;
  const timeRange = enlightenTimeRangeParam(options.timeRange ?? "today");
  if (!timeRange) return null;
  let email: string | null = null;
  if (options.userEmail !== undefined) {
    email = (options.userEmail || "").trim();
    if (!email) return null;
  }
  const url = new URL(base);
  url.pathname = `${url.pathname.replace(/\/+$/, "")}/explore`;
  url.search = "";
  url.hash = "";
  if (email) url.searchParams.set("user_email", email);
  url.searchParams.set("time_range", timeRange);
  url.searchParams.set("sentiment", sentiment);
  return url.toString();
}

/** Builds the Enlighten call viewer link for a single call (interaction) ID. */
export function buildEnlightenCallUrl(baseUrl: string, callId: string): string | null {
  const base = normalizeEnlightenBaseUrl(baseUrl);
  const id = callId.trim();
  if (!base || !id) return null;
  const url = new URL(base);
  url.pathname = `${url.pathname.replace(/\/+$/, "")}/viewer`;
  url.search = "";
  url.hash = "";
  url.searchParams.set("interaction_id", id);
  return url.toString();
}

/** Minimal call shape needed to decide whether a call links to Enlighten. */
export interface EnlightenLinkableCall {
  id: string;
  status: "active" | "answered" | "ended" | "missed";
  duration: number | null;
  sentiment: "Positive" | "Neutral" | "Negative" | null;
}

/** True while a call is still ringing or being talked on. */
export function isCallLive(call: Pick<EnlightenLinkableCall, "status" | "duration">): boolean {
  return call.status === "active" || (call.status === "answered" && call.duration == null);
}

/**
 * Per-call Enlighten viewer link, or null when the call should not link:
 * the setting is cleared, the call has no ID, the call is still live, or the
 * call has no sentiment (Enlighten only has calls it registered a sentiment for).
 */
export function enlightenCallHref(baseUrl: string | null | undefined, call: EnlightenLinkableCall): string | null {
  if (!baseUrl || !call.id || isCallLive(call)) return null;
  if (call.sentiment !== "Positive" && call.sentiment !== "Neutral" && call.sentiment !== "Negative") return null;
  return buildEnlightenCallUrl(baseUrl, call.id);
}
