import type { AgentAvailability } from "./schema";

// ---------------------------------------------------------------------------
// Parsing (server side): pull the custom busy reason and busy-until end time
// out of a raw availability payload from the phone system. The payload is the
// agent's full current state, so every event replaces earlier values.
// ---------------------------------------------------------------------------

export interface StatusReason {
  code?: string;
  label?: string;
}

function str(v: unknown): string | undefined {
  if (typeof v === "string" && v.trim()) return v.trim();
  if (typeof v === "number" && Number.isFinite(v)) return String(v);
  return undefined;
}

export function parseStatusReason(raw: any): StatusReason | undefined {
  if (!raw) return undefined;
  const r = raw.statusReason;
  let code: string | undefined;
  let label: string | undefined;
  if (r && typeof r === "object") {
    code = str(r.code) ?? str(r.id) ?? str(r.key);
    label = str(r.label) ?? str(r.displayName) ?? str(r.name) ?? str(r.description);
  } else if (typeof r === "string") {
    code = str(r);
  }
  code = code ?? str(raw.statusReasonCode);
  label = label ?? str(raw.statusReasonLabel) ?? str(raw.statusReasonDisplayName);
  if (!code && !label) return undefined;
  return { ...(code ? { code } : {}), ...(label ? { label } : {}) };
}

function toIso(v: unknown): string | undefined {
  if (v == null || v === "") return undefined;
  let ms: number;
  if (typeof v === "number") {
    // Accept epoch seconds as well as epoch milliseconds.
    ms = v < 1e12 ? v * 1000 : v;
  } else if (typeof v === "string") {
    ms = /^\d+$/.test(v.trim()) ? Number(v) : Date.parse(v);
    if (/^\d+$/.test(v.trim()) && ms < 1e12) ms *= 1000;
  } else {
    return undefined;
  }
  if (!Number.isFinite(ms)) return undefined;
  return new Date(ms).toISOString();
}

const UNTIL_KEYS = [
  "busyUntil",
  "notAvailableUntil",
  "statusUntil",
  "statusEndsAt",
  "statusEndAt",
  "statusEndTimestamp",
  "untilAt",
  "untilTimestamp",
  "until",
  "endsAt",
  "endAt",
];

export function parseBusyUntil(raw: any): string | undefined {
  if (!raw) return undefined;
  for (const k of UNTIL_KEYS) {
    const iso = toIso(raw[k]);
    if (iso) return iso;
  }
  const r = raw.statusReason;
  if (r && typeof r === "object") {
    for (const k of UNTIL_KEYS) {
      const iso = toIso(r[k]);
      if (iso) return iso;
    }
  }
  return undefined;
}

export function parseAgentAvailability(
  raw: any,
  mapStatus: (s: any) => AgentAvailability["status"],
): AgentAvailability {
  return {
    status: mapStatus(raw?.status),
    statusAt: raw?.statusAt || new Date().toISOString(),
    statusTimestamp: raw?.statusTimestamp || Date.now(),
    availabilitySummary: raw?.availabilitySummary || "",
    notAvailableReason: raw?.notAvailableReason || undefined,
    statusReason: parseStatusReason(raw),
    busyUntil: parseBusyUntil(raw),
    callId: raw?.callId || undefined,
  };
}

// ---------------------------------------------------------------------------
// Presentation (client side): the busy label shown on the roster.
// ---------------------------------------------------------------------------

// "1:20pm" in the viewer's time zone (or the given one), no zone abbreviation.
export function formatUntilTime(iso: string, timeZone?: string): string | null {
  const d = new Date(iso);
  if (isNaN(d.getTime())) return null;
  const parts = new Intl.DateTimeFormat("en-US", {
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
    ...(timeZone ? { timeZone } : {}),
  }).formatToParts(d);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return `${get("hour")}:${get("minute")}${get("dayPeriod").toLowerCase()}`;
}

// Matches the summary's "Until …" segment (up to the next "•" separator).
const UNTIL_SEGMENT = /\buntil\b[^•]*/i;

export function getBusyLabel(a: AgentAvailability, timeZone?: string): string {
  const summary = a.availabilitySummary?.trim() || "";
  const reasonLabel = a.statusReason?.label?.trim();
  const until = a.busyUntil ? formatUntilTime(a.busyUntil, timeZone) : null;

  if (summary) {
    if (!until) return summary;
    const m = summary.match(UNTIL_SEGMENT);
    if (m) {
      const trailing = /\s$/.test(m[0]) ? " " : "";
      return summary.replace(UNTIL_SEGMENT, `Until ${until}${trailing}`);
    }
    // No recognisable "Until" part: rebuild from the reason label, but only
    // when the summary is describing that reason — a summary for a different
    // state (e.g. "Busy • On a call") is authoritative and shown unchanged.
    if (reasonLabel && summary.toLowerCase().includes(reasonLabel.toLowerCase())) {
      return `Busy • ${reasonLabel} • Until ${until}`;
    }
    return summary;
  }

  if (until && reasonLabel) return `Busy • ${reasonLabel} • Until ${until}`;
  return a.notAvailableReason || "On a call";
}
