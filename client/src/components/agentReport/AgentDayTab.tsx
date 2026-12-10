import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ChevronLeft, ChevronRight, Loader2, Zap, RotateCcw } from "lucide-react";
import {
  STATE_COLORS,
  STATE_LABELS,
  NO_DATA_STYLE,
  addDays,
  busyShade,
  fmtDate,
  fmtDuration,
  fmtHours,
  fmtTime,
  initials,
} from "@/lib/agentReport";
import { EmptyState, FilterField, RetentionNote, SectionTitle, SourceBadge, StateLegend } from "./common";
import type { DayResponse, GroupTeam, LogRow, Segment } from "./types";

export function AgentDayTab(props: {
  base: string;
  today: string;
  minDate: string;
  agents: { userId: string; displayName: string }[];
  teams: GroupTeam[];
  userId: string | null;
  date: string;
  onChange: (userId: string, date: string, opts?: { replace?: boolean }) => void;
  timezone: string;
}) {
  const { base, today, userId, date } = props;
  const { data, isLoading, isError } = useQuery<DayResponse>({
    queryKey: [`${base}/agent/${encodeURIComponent(userId || "")}/day?date=${date}`],
    enabled: !!userId,
    staleTime: 30_000,
  });

  const busyOrder = useMemo(
    () =>
      (data?.reasons || [])
        .filter((r) => r.status === "busy" && r.code !== "busyOnACall")
        .sort((a, b) => b.seconds - a.seconds)
        .map((r) => r.code),
    [data],
  );

  if (!userId) {
    return <Card className="p-4"><EmptyState>No agents recorded for these teams yet.</EmptyState></Card>;
  }

  const s = data?.summary;
  const loggedIn = s ? s.available + s.onCall + s.busy : 0;
  const pct = (n: number) => (loggedIn > 0 ? `${Math.round((n / loggedIn) * 100)}%` : "—");
  const tz = data?.timezone || props.timezone;

  return (
    <div className="flex flex-col gap-4 flex-1">
      <Card className="p-4 flex flex-wrap items-center gap-4 justify-between">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-11 h-11 rounded-full bg-secondary flex items-center justify-center text-sm font-semibold shrink-0">
            {initials(data?.displayName || props.agents.find((a) => a.userId === userId)?.displayName || "?")}
          </div>
          <div className="min-w-0">
            <h2 className="text-lg font-semibold leading-tight" data-testid="text-agent-name">
              {data?.displayName || props.agents.find((a) => a.userId === userId)?.displayName || userId}
            </h2>
            <div className="flex flex-wrap items-center gap-1 mt-1">
              {(data?.teams || []).map((t) => (
                <Badge key={t.teamId} variant="secondary" className="text-[10px] px-1.5 py-0">{t.teamName}</Badge>
              ))}
              <span className="text-xs text-muted-foreground ml-1">{fmtDate(date, { weekday: "long", day: "numeric", month: "long", year: "numeric" })}</span>
            </div>
          </div>
        </div>
        {s && (
          <div className="flex flex-wrap gap-4 text-xs" data-testid="day-split">
            <Split label="Logged in" value={fmtHours(loggedIn)} />
            <Split label="Available" value={pct(s.available)} color={STATE_COLORS.available} />
            <Split label="On a call" value={pct(s.onCall)} color={STATE_COLORS.on_call} />
            <Split label="Busy (other)" value={pct(s.busy)} color={STATE_COLORS.busy} />
            <Split label="Offline" value={fmtHours(s.offline)} color={STATE_COLORS.offline} />
            <Split label="Rapid toggles" value={String(s.rapidToggles)} />
            <Split label="Missed offers" value={String(s.missedOffers)} />
          </div>
        )}
        <div className="flex items-end gap-3">
          <FilterField label="Agent">
            <Select value={userId} onValueChange={(v) => props.onChange(v, date)}>
              <SelectTrigger className="h-8 w-[180px] text-xs" data-testid="select-day-agent"><SelectValue /></SelectTrigger>
              <SelectContent>
                {props.agents.map((a) => <SelectItem key={a.userId} value={a.userId}>{a.displayName}</SelectItem>)}
              </SelectContent>
            </Select>
          </FilterField>
          <FilterField label="Day">
            <div className="flex items-center gap-1">
              <Button size="icon" variant="ghost" className="h-8 w-8" disabled={date <= props.minDate} onClick={() => props.onChange(userId, addDays(date, -1))} data-testid="button-prev-day">
                <ChevronLeft className="w-4 h-4" />
              </Button>
              <Input
                type="date"
                className="h-8 w-[140px] text-xs"
                value={date}
                min={props.minDate}
                max={today}
                onChange={(e) => e.target.value && props.onChange(userId, e.target.value, { replace: true })}
                data-testid="input-day"
              />
              <Button size="icon" variant="ghost" className="h-8 w-8" disabled={date >= today} onClick={() => props.onChange(userId, addDays(date, 1))} data-testid="button-next-day">
                <ChevronRight className="w-4 h-4" />
              </Button>
            </div>
          </FilterField>
        </div>
      </Card>

      {isLoading && <div className="flex justify-center py-10"><Loader2 className="w-5 h-5 animate-spin text-muted-foreground" /></div>}
      {isError && <EmptyState>Couldn't load this day.</EmptyState>}

      {data && !data.inLogWindow && (
        <Card className="p-4 border-dashed">
          <p className="text-sm">
            The timeline and change log are kept for the last {data.logRetentionDays} days only. This day shows totals from the daily summary.
          </p>
          {!s && <p className="text-sm text-muted-foreground mt-2">No activity recorded on this day.</p>}
        </Card>
      )}

      {data && data.inLogWindow && !s && (
        <Card className="p-4"><EmptyState>No activity recorded for this agent on this day.</EmptyState></Card>
      )}

      {data && data.inLogWindow && s && (
        <>
          <Card className="p-4">
            <SectionTitle
              right={<StateLegend />}
            >
              Status timeline <RetentionNote>Last {data.logRetentionDays} days only</RetentionNote>
            </SectionTitle>
            <Timeline data={data} busyOrder={busyOrder} />
          </Card>

          {/* Fills the remaining window height; each card scrolls internally via an absolutely
              positioned body so content never stretches the row. Cards keep a 420px floor,
              below which the whole page scrolls instead. */}
          <div className="grid grid-cols-1 xl:grid-cols-3 gap-4 flex-1" data-testid="day-bottom-row">
            <Card className="p-0 overflow-hidden xl:col-span-2 flex flex-col min-h-[420px]">
              <div className="px-4 pt-4">
                <SectionTitle right={<span className="text-xs text-muted-foreground">{s.changes} changes · times in {tz}</span>}>
                  Status change log <RetentionNote>Last {data.logRetentionDays} days only</RetentionNote>
                </SectionTitle>
              </div>
              <ChangeLog rows={data.log} tz={tz} busyOrder={busyOrder} rapidSeconds={data.rapidToggleSeconds} />
            </Card>
            <Card className="p-4 flex flex-col min-h-[420px]">
              <SectionTitle right={<span className="text-xs text-muted-foreground tabular-nums">{fmtHours(s.busy)} · excl. calls</span>}>
                Busy reason breakdown
              </SectionTitle>
              <div className="relative flex-1">
                <div className="absolute inset-0 overflow-auto" data-testid="scroll-reason-breakdown">
                  <ReasonBreakdown reasons={data.reasons.filter((r) => r.status === "busy" && r.code !== "busyOnACall")} total={s.busy} busyOrder={busyOrder} />
                  {data.reasons.some((r) => r.status === "offline") && (
                    <>
                      <div className="h-px bg-border my-4" />
                      <SectionTitle>Offline reasons</SectionTitle>
                      <ReasonBreakdown reasons={data.reasons.filter((r) => r.status === "offline")} total={s.offline} color={STATE_COLORS.offline} />
                    </>
                  )}
                </div>
              </div>
            </Card>
          </div>
        </>
      )}
    </div>
  );
}

function Split({ label, value, color }: { label: string; value: string; color?: string }) {
  return (
    <div className="flex flex-col">
      <span className="text-[11px] text-muted-foreground uppercase tracking-wider flex items-center gap-1">
        {color && <span className="w-2 h-2 rounded-full" style={{ background: color }} />}
        {label}
      </span>
      <span className="text-base font-semibold tabular-nums">{value}</span>
    </div>
  );
}

function segColor(seg: Segment, busyOrder: string[]) {
  if (seg.state === "busy") return busyShade(seg.reasonCode, busyOrder);
  return (STATE_COLORS as any)[seg.state];
}

function Timeline({ data, busyOrder }: { data: DayResponse; busyOrder: string[] }) {
  const span = data.dayEnd - data.dayStart;
  const pos = (ms: number) => `${((ms - data.dayStart) / span) * 100}%`;
  const hours = Array.from({ length: 13 }, (_, i) => i * 2);
  const rapid = data.log.filter((l) => l.rapidToggle);
  const future = data.now < data.dayEnd ? data.now : null;
  return (
    <div className="pt-5" data-testid="timeline">
      <div className="relative h-10 rounded bg-muted/30 overflow-visible">
        {data.segments.map((seg, i) => (
          <div
            key={i}
            className="absolute top-0 bottom-0"
            title={`${fmtTime(seg.start, data.timezone)}–${fmtTime(seg.end, data.timezone)} · ${
              seg.state === "busy" || seg.state === "offline" ? `${STATE_LABELS[seg.state]}${seg.reasonLabel || seg.reasonCode ? ` · ${seg.reasonLabel || seg.reasonCode}` : ""}` : STATE_LABELS[seg.state]
            } · ${fmtDuration((seg.end - seg.start) / 1000)}`}
            style={{
              left: pos(seg.start),
              width: `${((seg.end - seg.start) / span) * 100}%`,
              ...(seg.state === "nodata" ? NO_DATA_STYLE : { background: segColor(seg, busyOrder) }),
            }}
          />
        ))}
        {rapid.map((r) => (
          <div key={r.eventId} className="absolute -top-4 -translate-x-1/2 flex flex-col items-center" style={{ left: pos(r.statusAt) }} title={`Rapid toggle at ${fmtTime(r.statusAt, data.timezone, true)}`}>
            <Zap className="w-3.5 h-3.5 text-rose-400 fill-rose-400" />
            <div className="w-px h-12 bg-rose-400/70" />
          </div>
        ))}
        {future && (
          <div className="absolute top-0 bottom-0 right-0 border-l border-dashed border-muted-foreground/50" style={{ left: pos(future) }} title="Now" />
        )}
      </div>
      <div className="relative h-5 mt-1">
        {hours.map((h) => (
          <span key={h} className="absolute -translate-x-1/2 text-[10px] text-muted-foreground font-mono" style={{ left: `${(h / 24) * 100}%` }}>
            {String(h).padStart(2, "0")}
          </span>
        ))}
      </div>
      {rapid.length > 0 && (
        <p className="text-xs text-muted-foreground mt-1 flex items-center gap-1">
          <Zap className="w-3 h-3 text-rose-400" /> Rapid toggle: agent went from Available to Offline or Busy and back to Available within {data.rapidToggleSeconds}s
        </p>
      )}
    </div>
  );
}

function statusBadge(row: LogRow, busyOrder: string[]) {
  const state = row.status === "ringing" ? "available" : row.status === "busy" ? (row.reasonCode === "busyOnACall" ? "on_call" : "busy") : row.status;
  const color = state === "busy" ? busyShade(row.reasonCode, busyOrder) : (STATE_COLORS as any)[state];
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-medium">
      <span className="w-2 h-2 rounded-full" style={{ background: color }} />
      {state === "on_call" ? "On a call" : { ringing: "Ringing", available: "Available", busy: "Busy", offline: "Offline" }[row.status]}
    </span>
  );
}

function ChangeLog({ rows, tz, busyOrder, rapidSeconds }: { rows: LogRow[]; tz: string; busyOrder: string[]; rapidSeconds: number }) {
  if (!rows.length) return <EmptyState>No status changes on this day — the agent stayed in the status shown on the timeline.</EmptyState>;
  return (
    <div className="relative flex-1">
      <div className="absolute inset-0 overflow-auto" data-testid="scroll-change-log">
        <table className="w-full text-sm" data-testid="table-change-log">
          <thead className="sticky top-0 bg-card border-y">
            <tr className="text-[11px] uppercase tracking-wider text-muted-foreground">
              <th className="px-3 py-2 text-left font-medium">Time</th>
              <th className="px-3 py-2 text-left font-medium">Status</th>
              <th className="px-3 py-2 text-left font-medium">Reason</th>
              <th className="px-3 py-2 text-right font-medium">Duration</th>
              <th className="px-3 py-2 text-left font-medium">Set by</th>
              <th className="px-3 py-2 text-left font-medium">Flag</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.eventId} className={`border-b last:border-0 ${r.rapidToggle ? "bg-rose-500/5" : ""}`}>
                <td className="px-3 py-2 font-mono text-xs tabular-nums">{fmtTime(r.statusAt, tz, true)}</td>
                <td className="px-3 py-2">{statusBadge(r, busyOrder)}</td>
                <td className="px-3 py-2 text-xs">
                  {r.reasonCode ? (
                    <div>
                      <div>{r.reasonLabel || r.reasonName}</div>
                      <div className="font-mono text-[10px] text-muted-foreground">{r.reasonCode}</div>
                    </div>
                  ) : <span className="text-muted-foreground">—</span>}
                </td>
                <td className="px-3 py-2 text-right tabular-nums text-xs">{fmtDuration(r.duration)}</td>
                <td className="px-3 py-2"><SourceBadge source={r.source} /></td>
                <td className="px-3 py-2 text-xs">
                  {r.rapidToggle && (
                    <span className="inline-flex items-center gap-1 text-rose-400" title={`Back to Available within ${rapidSeconds}s of going Offline or Busy`}>
                      <Zap className="w-3 h-3" /> Rapid toggle
                    </span>
                  )}
                  {r.snapshot && (
                    <span className="inline-flex items-center gap-1 text-muted-foreground" title="Picked up from a team update; the original change event wasn't received">
                      <RotateCcw className="w-3 h-3" /> From team update
                    </span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function ReasonBreakdown({
  reasons,
  total,
  busyOrder,
  color,
}: {
  reasons: DayResponse["reasons"];
  total: number;
  busyOrder?: string[];
  color?: string;
}) {
  const list = [...reasons].sort((a, b) => b.seconds - a.seconds);
  if (!list.length || total <= 0) return <EmptyState>None on this day.</EmptyState>;
  return (
    <div className="flex flex-col gap-3">
      {list.map((r) => (
        <div key={`${r.status}:${r.code}`} className="flex flex-col gap-1">
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="flex items-center gap-2 min-w-0">
              <span className="truncate">{r.label}</span>
              <SourceBadge source={r.source} />
            </span>
            <span className="tabular-nums text-muted-foreground shrink-0">{fmtDuration(r.seconds)} · {r.count}×</span>
          </div>
          <div className="h-2 rounded bg-muted/40 overflow-hidden">
            <div className="h-full rounded" style={{ width: `${(r.seconds / total) * 100}%`, background: color || busyShade(r.code, busyOrder || []) }} />
          </div>
        </div>
      ))}
    </div>
  );
}
