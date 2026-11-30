import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Card } from "@/components/ui/card";
import { ArrowDown, ArrowUp, Archive } from "lucide-react";
import { PRESETS, STATE_COLORS, STATE_LABELS, NO_DATA_STYLE, type Preset } from "@/lib/agentReport";
import type { ReactNode } from "react";

export function RangePicker({
  preset,
  onPreset,
  custom,
  onCustom,
  today,
  minDate,
}: {
  preset: Preset;
  onPreset: (p: Preset) => void;
  custom: { from: string; to: string };
  onCustom: (r: { from: string; to: string }) => void;
  today: string;
  minDate: string;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-[11px] font-medium text-muted-foreground uppercase tracking-wider">Date range</span>
      <div className="flex flex-wrap items-center gap-2">
        <div className="inline-flex rounded-md border bg-card p-0.5" role="group">
          {PRESETS.map((p) => (
            <button
              key={p.value}
              type="button"
              onClick={() => onPreset(p.value)}
              className={`px-2.5 py-1 text-xs rounded-[5px] transition-colors ${
                preset === p.value ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground"
              }`}
              data-testid={`button-preset-${p.value}`}
            >
              {p.label}
            </button>
          ))}
        </div>
        {preset === "custom" && (
          <div className="flex items-center gap-1.5">
            <Input
              type="date"
              className="h-8 w-[140px] text-xs"
              value={custom.from}
              min={minDate}
              max={today}
              onChange={(e) => e.target.value && onCustom({ ...custom, from: e.target.value })}
              data-testid="input-range-from"
            />
            <span className="text-xs text-muted-foreground">to</span>
            <Input
              type="date"
              className="h-8 w-[140px] text-xs"
              value={custom.to}
              min={minDate}
              max={today}
              onChange={(e) => e.target.value && onCustom({ ...custom, to: e.target.value })}
              data-testid="input-range-to"
            />
          </div>
        )}
      </div>
    </div>
  );
}

export function FilterField({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-[11px] font-medium text-muted-foreground uppercase tracking-wider">{label}</span>
      {children}
    </div>
  );
}

export function KpiTile({
  label,
  value,
  color,
  delta,
  deltaUnit = "pts",
  hint,
  testId,
}: {
  label: string;
  value: string;
  color: string;
  delta?: number | null;
  deltaUnit?: string;
  hint?: string;
  testId: string;
}) {
  return (
    <Card className="p-4 flex flex-col gap-1" data-testid={testId}>
      <div className="flex items-center gap-2">
        <span className="w-2 h-2 rounded-full" style={{ background: color }} />
        <span className="text-xs font-medium text-muted-foreground uppercase tracking-wider">{label}</span>
      </div>
      <span className="text-3xl font-semibold tabular-nums">{value}</span>
      <span className="text-xs text-muted-foreground tabular-nums flex items-center gap-1">
        {delta == null ? (
          hint || "No previous data"
        ) : (
          <>
            {delta > 0 ? <ArrowUp className="w-3 h-3" /> : delta < 0 ? <ArrowDown className="w-3 h-3" /> : null}
            {delta > 0 ? "+" : ""}
            {delta.toFixed(1)} {deltaUnit} vs previous period
          </>
        )}
      </span>
    </Card>
  );
}

export function StateLegend({ states = ["available", "on_call", "busy", "offline", "nodata"] as string[] }) {
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
      {states.map((s) => (
        <span key={s} className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <span
            className="w-3 h-3 rounded-sm border border-border/60"
            style={s === "nodata" ? NO_DATA_STYLE : { background: (STATE_COLORS as any)[s] }}
          />
          {STATE_LABELS[s]}
        </span>
      ))}
    </div>
  );
}

export function SourceBadge({ source }: { source: "system" | "agent" | null }) {
  if (!source) return <span className="text-xs text-muted-foreground">—</span>;
  return (
    <Badge
      variant="outline"
      className={`text-[10px] font-medium ${source === "system" ? "border-sky-500/40 text-sky-500" : "border-violet-500/40 text-violet-400"}`}
    >
      {source === "system" ? "System" : "Agent"}
    </Badge>
  );
}

export function RetentionNote({ children }: { children: ReactNode }) {
  return (
    <span className="inline-flex items-center gap-1 text-[11px] text-muted-foreground border border-dashed border-border rounded px-1.5 py-0.5">
      <Archive className="w-3 h-3" />
      {children}
    </span>
  );
}

export function SectionTitle({ children, right }: { children: ReactNode; right?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
      <h3 className="text-xs font-medium text-muted-foreground uppercase tracking-wider flex items-center gap-2">{children}</h3>
      {right}
    </div>
  );
}

export function EmptyState({ children }: { children: ReactNode }) {
  return <p className="text-sm text-muted-foreground py-6 text-center">{children}</p>;
}
