// Formatting, colours and date presets for the agent performance reports.

import type { CSSProperties } from "react";

export const STATE_COLORS = {
  available: "#10b981",
  on_call: "hsl(217 91% 58%)",
  busy: "#f59e0b",
  offline: "#71717a",
  nodata: "transparent",
} as const;

export const STATE_LABELS: Record<string, string> = {
  available: "Available",
  on_call: "On a call",
  busy: "Busy (other)",
  offline: "Offline",
  nodata: "No data",
};

// Different amber shades so busy reasons can be told apart.
const BUSY_SHADES = ["#f59e0b", "#d97706", "#fcd34d", "#b45309", "#fbbf24", "#92400e", "#fde68a", "#78350f"];

export function busyShade(code: string | null | undefined, order: string[]): string {
  const i = order.indexOf(code || "");
  return BUSY_SHADES[(i < 0 ? 0 : i) % BUSY_SHADES.length];
}

// Hatched fill used for "No data" segments.
export const NO_DATA_STYLE: CSSProperties = {
  backgroundImage:
    "repeating-linear-gradient(135deg, hsl(var(--muted-foreground) / 0.35) 0 2px, transparent 2px 6px)",
  backgroundColor: "hsl(var(--muted) / 0.4)",
};

export function fmtHours(seconds: number): string {
  if (!seconds) return "0h";
  const h = seconds / 3600;
  if (h >= 10) return `${Math.round(h)}h`;
  return `${h.toFixed(1)}h`;
}

export function fmtDuration(seconds: number | null | undefined): string {
  if (seconds == null) return "—";
  const s = Math.round(seconds);
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ${String(s % 60).padStart(2, "0")}s`;
  const h = Math.floor(m / 60);
  return `${h}h ${String(m % 60).padStart(2, "0")}m`;
}

export function fmtPct(p: number | null | undefined): string {
  return p == null ? "—" : `${p.toFixed(p >= 10 ? 0 : 1)}%`;
}

export function fmtTime(ms: number, tz: string, withSeconds = false): string {
  return new Date(ms).toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
    ...(withSeconds ? { second: "2-digit" } : {}),
    hour12: false,
    timeZone: tz,
  });
}

export function fmtDate(date: string, opts: Intl.DateTimeFormatOptions = { weekday: "short", day: "numeric", month: "short" }): string {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString([], { ...opts, timeZone: "UTC" });
}

export function addDays(date: string, n: number): string {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

export type Preset = "today" | "yesterday" | "week" | "last7" | "month" | "custom";

export const PRESETS: { value: Preset; label: string }[] = [
  { value: "today", label: "Today" },
  { value: "yesterday", label: "Yesterday" },
  { value: "week", label: "This week" },
  { value: "last7", label: "Last 7 days" },
  { value: "month", label: "This month" },
  { value: "custom", label: "Custom" },
];

export function presetRange(preset: Preset, today: string, custom: { from: string; to: string }): { from: string; to: string } {
  switch (preset) {
    case "today":
      return { from: today, to: today };
    case "yesterday": {
      const y = addDays(today, -1);
      return { from: y, to: y };
    }
    case "week": {
      const [y, m, d] = today.split("-").map(Number);
      const dow = (new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7; // Monday = 0
      return { from: addDays(today, -dow), to: today };
    }
    case "last7":
      return { from: addDays(today, -6), to: today };
    case "month":
      return { from: today.slice(0, 8) + "01", to: today };
    case "custom":
      return custom;
  }
}

export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] || "") + (parts.length > 1 ? parts[parts.length - 1][0] : "")).toUpperCase() || "?";
}
