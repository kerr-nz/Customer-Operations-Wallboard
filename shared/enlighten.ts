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

/** Builds the Enlighten explore link for today's calls with the given sentiment. */
export function buildEnlightenExploreUrl(baseUrl: string, sentiment: EnlightenSentiment): string | null {
  const base = normalizeEnlightenBaseUrl(baseUrl);
  if (!base) return null;
  const url = new URL(base);
  url.pathname = `${url.pathname.replace(/\/+$/, "")}/explore`;
  url.search = "";
  url.hash = "";
  url.searchParams.set("time_range", "today");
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
