import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ArrowDown, ArrowUp, ChevronRight, Loader2 } from "lucide-react";
import {
  STATE_COLORS,
  NO_DATA_STYLE,
  fmtDate,
  fmtHours,
  fmtPct,
  presetRange,
  type Preset,
} from "@/lib/agentReport";
import { EmptyState, FilterField, KpiTile, RangePicker, RetentionNote, SectionTitle, StateLegend } from "./common";
import type { AgentRow, GroupTeam, SummaryResponse } from "./types";
import { SENTIMENT_STYLES } from "@/components/SentimentPanel";
import { SentimentCountLink } from "@/components/SentimentCountLink";
import type { EnlightenTimeRange } from "@shared/enlighten";

type SortKey =
  | "displayName"
  | "loggedIn"
  | "pctAvailable"
  | "pctOnCall"
  | "pctBusy"
  | "offline"
  | "topBusy"
  | "rapidToggles"
  | "missedOffers"
  | "positive"
  | "neutral"
  | "negative";

const STATUS_FILTERS = [
  { value: "all", label: "All statuses" },
  { value: "available", label: "Had Available time" },
  { value: "onCall", label: "Had On a call time" },
  { value: "busy", label: "Had Busy (other) time" },
  { value: "offline", label: "Had Offline time" },
  { value: "rapid", label: "Has rapid toggles" },
];

const SORT_KEYS: SortKey[] = [
  "displayName", "loggedIn", "pctAvailable", "pctOnCall", "pctBusy", "offline",
  "topBusy", "rapidToggles", "missedOffers", "positive", "neutral", "negative",
];

function parseSort(s: string): { key: SortKey; dir: 1 | -1 } {
  const dir = s.startsWith("-") ? -1 : 1;
  const key = s.replace(/^-/, "") as SortKey;
  return SORT_KEYS.includes(key) ? { key, dir } : { key: "displayName", dir: 1 };
}

export function SummaryTab(props: {
  base: string;
  today: string;
  minDate: string;
  preset: Preset;
  onPreset: (p: Preset) => void;
  custom: { from: string; to: string };
  onCustom: (r: { from: string; to: string }) => void;
  teamId: string;
  onTeam: (t: string) => void;
  teams: GroupTeam[];
  /** Report opened for a single team: hide the team filter. */
  lockTeam?: boolean;
  /** Agent filter ("" = all agents). */
  agentId: string;
  onAgent: (userId: string) => void;
  onOpenAgent: (userId: string, date?: string) => void;
  statusFilter: string;
  onStatusFilter: (s: string) => void;
  /** "key" ascending or "-key" descending; "" = by name. */
  sort: string;
  onSort: (s: string) => void;
  /** Enlighten base address; when null the Positive/Negative counts are not links. */
  enlightenUrl?: string | null;
}) {
  const { base, today, preset, custom, teamId, teams, agentId } = props;
  const statusFilter = STATUS_FILTERS.some((s) => s.value === props.statusFilter) ? props.statusFilter : "all";
  const sort = parseSort(props.sort);

  const range = presetRange(preset, today, custom);
  const qs = new URLSearchParams({ from: range.from, to: range.to, ...(teamId ? { teamId } : {}), ...(agentId ? { agentId } : {}) });
  const { data, isLoading, isError } = useQuery<SummaryResponse>({ queryKey: [`${base}/summary?${qs}`], staleTime: 30_000 });

  const teamName = useMemo(() => new Map(teams.map((t) => [t.teamId, t.teamName])), [teams]);

  const rows = useMemo(() => {
    if (!data) return [];
    let list = data.agents;
    if (statusFilter !== "all") {
      list = list.filter((a) =>
        statusFilter === "available" ? a.available > 0
          : statusFilter === "onCall" ? a.onCall > 0
          : statusFilter === "busy" ? a.busy > 0
          : statusFilter === "offline" ? a.offline > 0
          : a.rapidToggles > 0,
      );
    }
    const val = (a: AgentRow): string | number => {
      switch (sort.key) {
        case "displayName": return a.displayName.toLowerCase();
        case "topBusy": return a.topBusyReason?.label.toLowerCase() || "";
        default: return (a[sort.key] as number | null) ?? -1;
      }
    };
    return [...list].sort((a, b) => {
      // Agents with no activity always sit at the bottom.
      if (a.hasActivity !== b.hasActivity) return a.hasActivity ? -1 : 1;
      const x = val(a), y = val(b);
      return (x < y ? -1 : x > y ? 1 : 0) * sort.dir;
    });
  }, [data, statusFilter, sort]);

  // Enlighten links cover exactly the report's dates: "today", else a custom range.
  const enlightenRange: EnlightenTimeRange | undefined = data
    ? data.range.from === data.today && data.range.to === data.today
      ? "today"
      : { from: data.range.from, to: data.range.to }
    : undefined;

  const k = data?.kpis;
  const delta = (cur: number | null | undefined, prev: number | null | undefined) =>
    cur == null || prev == null ? null : Math.round((cur - prev) * 10) / 10;

  const header = (key: SortKey, label: string, align: "left" | "right" = "right") => (
    <th
      className={`px-3 py-2 font-medium text-[11px] uppercase tracking-wider text-muted-foreground cursor-pointer select-none whitespace-nowrap ${align === "right" ? "text-right" : "text-left"}`}
      onClick={() => {
        const dir = sort.key === key ? (sort.dir === 1 ? -1 : 1) : key === "displayName" || key === "topBusy" ? 1 : -1;
        props.onSort(key === "displayName" && dir === 1 ? "" : `${dir === -1 ? "-" : ""}${key}`);
      }}
      data-testid={`sort-${key}`}
    >
      <span className="inline-flex items-center gap-1">
        {label}
        {sort.key === key && (sort.dir === 1 ? <ArrowUp className="w-3 h-3" /> : <ArrowDown className="w-3 h-3" />)}
      </span>
    </th>
  );

  return (
    <div className="flex flex-col gap-4">
      <Card className="p-4 flex flex-wrap items-end gap-4">
        <RangePicker preset={preset} onPreset={props.onPreset} custom={custom} onCustom={props.onCustom} today={today} minDate={props.minDate} />
        {!props.lockTeam && (
        <FilterField label="Team">
          <Select value={teamId || "all"} onValueChange={(v) => props.onTeam(v === "all" ? "" : v)}>
            <SelectTrigger className="h-8 w-[180px] text-xs" data-testid="select-team"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All teams on this board</SelectItem>
              {teams.map((t) => <SelectItem key={t.teamId} value={t.teamId}>{t.teamName}</SelectItem>)}
            </SelectContent>
          </Select>
        </FilterField>
        )}
        <FilterField label="Agent">
          <Select value={agentId || "all"} onValueChange={(v) => props.onAgent(v === "all" ? "" : v)}>
            <SelectTrigger className="h-8 w-[180px] text-xs" data-testid="select-agent"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All agents</SelectItem>
              {(data?.allAgents || []).map((a) => <SelectItem key={a.userId} value={a.userId}>{a.displayName}</SelectItem>)}
            </SelectContent>
          </Select>
        </FilterField>
        <FilterField label="Status">
          <Select value={statusFilter} onValueChange={props.onStatusFilter}>
            <SelectTrigger className="h-8 w-[180px] text-xs" data-testid="select-status"><SelectValue /></SelectTrigger>
            <SelectContent>
              {STATUS_FILTERS.map((s) => <SelectItem key={s.value} value={s.value}>{s.label}</SelectItem>)}
            </SelectContent>
          </Select>
        </FilterField>
        <div className="ml-auto self-center">
          <RetentionNote>Daily summaries kept for 1 year</RetentionNote>
        </div>
      </Card>

      {isError && <EmptyState>Couldn't load this range. Try a shorter range or refresh.</EmptyState>}
      {isLoading && (
        <div className="flex justify-center py-10"><Loader2 className="w-5 h-5 animate-spin text-muted-foreground" /></div>
      )}

      {data && k && (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <KpiTile testId="kpi-available" label="Available" color={STATE_COLORS.available} value={fmtPct(k.current.available)} delta={delta(k.current.available, k.previous.available)} hint="Share of logged-in time" />
            <KpiTile testId="kpi-oncall" label="On a call" color={STATE_COLORS.on_call} value={fmtPct(k.current.onCall)} delta={delta(k.current.onCall, k.previous.onCall)} hint="Share of logged-in time" />
            <KpiTile testId="kpi-busy" label="Busy (other)" color={STATE_COLORS.busy} value={fmtPct(k.current.busy)} delta={delta(k.current.busy, k.previous.busy)} hint="Share of logged-in time" />
            <KpiTile
              testId="kpi-loggedin"
              label="Logged-in hours"
              color={STATE_COLORS.offline}
              value={fmtHours(k.current.loggedIn)}
              delta={k.previous.loggedIn > 0 ? Math.round(((k.current.loggedIn - k.previous.loggedIn) / 3600) * 10) / 10 : null}
              deltaUnit="h"
              hint={`${fmtHours(k.current.offline)} offline`}
            />
          </div>

          <Card className="p-4">
            <SectionTitle right={<StateLegend />}>
              Status split by day
              <span className="normal-case tracking-normal font-normal">
                · {fmtDate(data.range.from)}{data.range.from !== data.range.to ? ` – ${fmtDate(data.range.to)}` : ""}
              </span>
            </SectionTitle>
            <DayBars days={data.days} />
            {k.noData > 0 && (
              <p className="text-xs text-muted-foreground mt-3">
                Hatched “No data” time is when the wallboard wasn't running or before an agent's first recorded change; it isn't counted in any status.
              </p>
            )}
          </Card>

          <Card className="p-0 overflow-hidden">
            <div className="px-4 pt-4">
              <SectionTitle right={<span className="text-xs text-muted-foreground" data-testid="text-agent-table-hint">{agentId ? "Click the agent to see their day" : "Click an agent to show only them"} · each agent counted once, even in several teams</span>}>
                Time in status by agent
              </SectionTitle>
            </div>
            {rows.length === 0 ? (
              <EmptyState>
                No agents recorded for these teams yet. Agents appear once the phone system sends team availability updates.
              </EmptyState>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm" data-testid="table-agents">
                  <thead className="border-y bg-muted/30">
                    <tr>
                      {header("displayName", "Agent", "left")}
                      {header("loggedIn", "Logged in")}
                      {header("pctAvailable", "Available")}
                      {header("pctOnCall", "On a call")}
                      {header("pctBusy", "Busy (other)")}
                      {header("offline", "Offline")}
                      {header("topBusy", "Top busy reason", "left")}
                      {header("rapidToggles", "Rapid toggles")}
                      {header("missedOffers", "Missed offers")}
                      {header("positive", "Positive")}
                      {header("neutral", "Neutral")}
                      {header("negative", "Negative")}
                      <th className="w-6" />
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((a) => (
                      <tr
                        key={a.userId}
                        className="border-b last:border-0 hover-elevate cursor-pointer"
                        onClick={() => (agentId ? props.onOpenAgent(a.userId, data.range.to) : props.onAgent(a.userId))}
                        data-testid={`row-agent-${a.userId}`}
                      >
                        <td className="px-3 py-2.5">
                          <div className="font-medium">{a.displayName}</div>
                          <div className="flex flex-wrap gap-1 mt-1">
                            {a.teamIds.map((t) => (
                              <Badge key={t} variant="secondary" className="text-[10px] px-1.5 py-0">{teamName.get(t) || t}</Badge>
                            ))}
                          </div>
                        </td>
                        {a.hasActivity ? (
                          <>
                            <td className="px-3 py-2.5 text-right tabular-nums">{fmtHours(a.loggedIn)}</td>
                            <PctCell pct={a.pctAvailable} color={STATE_COLORS.available} />
                            <PctCell pct={a.pctOnCall} color={STATE_COLORS.on_call} />
                            <PctCell pct={a.pctBusy} color={STATE_COLORS.busy} />
                            <td className="px-3 py-2.5 text-right tabular-nums text-muted-foreground">{fmtHours(a.offline)}</td>
                            <td className="px-3 py-2.5 text-xs">
                              {a.topBusyReason ? (
                                <span>{a.topBusyReason.label} <span className="text-muted-foreground tabular-nums">· {fmtHours(a.topBusyReason.seconds)}</span></span>
                              ) : <span className="text-muted-foreground">—</span>}
                            </td>
                            <td className="px-3 py-2.5 text-right"><FlagNum n={a.rapidToggles} /></td>
                            <td className="px-3 py-2.5 text-right tabular-nums">{a.missedOffers}</td>
                            <td className="px-3 py-2.5 text-right">
                              <SentimentCountLink
                                sentiment="positive"
                                count={a.positive}
                                email={a.email}
                                enlightenUrl={props.enlightenUrl}
                                timeRange={enlightenRange}
                                testId={`agent-positive-${a.userId}`}
                              />
                            </td>
                            <SentimentCell n={a.neutral} className={SENTIMENT_STYLES.neutral.color} />
                            <td className="px-3 py-2.5 text-right">
                              <SentimentCountLink
                                sentiment="negative"
                                count={a.negative}
                                email={a.email}
                                enlightenUrl={props.enlightenUrl}
                                timeRange={enlightenRange}
                                testId={`agent-negative-${a.userId}`}
                              />
                            </td>
                          </>
                        ) : (
                          <td colSpan={11} className="px-3 py-2.5 text-xs text-muted-foreground italic">No activity recorded</td>
                        )}
                        <td className="pr-3"><ChevronRight className="w-4 h-4 text-muted-foreground" /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <div className="px-4 py-2 border-t text-xs text-muted-foreground">
              {rows.length} agent{rows.length === 1 ? "" : "s"} · percentages are of logged-in time (Available + On a call + Busy)
            </div>
          </Card>
        </>
      )}
    </div>
  );
}

function PctCell({ pct, color }: { pct: number | null; color: string }) {
  return (
    <td className="px-3 py-2.5 text-right">
      <div className="inline-flex items-center gap-2 justify-end">
        <div className="w-14 h-1.5 rounded-full bg-muted overflow-hidden hidden md:block">
          <div className="h-full rounded-full" style={{ width: `${Math.min(100, pct || 0)}%`, background: color }} />
        </div>
        <span className="tabular-nums w-11 text-right">{fmtPct(pct)}</span>
      </div>
    </td>
  );
}

function SentimentCell({ n, className }: { n: number; className: string }) {
  return (
    <td className={`px-3 py-2.5 text-right tabular-nums ${n ? `font-medium ${className}` : "text-muted-foreground"}`}>{n}</td>
  );
}

function FlagNum({ n }: { n: number }) {
  if (!n) return <span className="tabular-nums text-muted-foreground">0</span>;
  return <span className="inline-flex min-w-[22px] justify-center px-1.5 py-px rounded text-[11px] font-semibold bg-rose-500/15 text-rose-400 tabular-nums">{n}</span>;
}

function DayBars({ days }: { days: SummaryResponse["days"] }) {
  const any = days.some((d) => d.available + d.onCall + d.busy + d.offline + d.noData > 0);
  if (!any) return <EmptyState>No agent activity recorded in this range yet.</EmptyState>;
  return (
    <div className="flex flex-col gap-1.5" data-testid="chart-day-bars">
      {days.map((d) => {
        const total = d.available + d.onCall + d.busy + d.offline + d.noData;
        const parts = [
          { key: "available", v: d.available },
          { key: "on_call", v: d.onCall },
          { key: "busy", v: d.busy },
          { key: "offline", v: d.offline },
          { key: "nodata", v: d.noData },
        ];
        return (
          <div key={d.date} className="flex items-center gap-3">
            <span className="w-24 text-xs text-muted-foreground tabular-nums shrink-0">{fmtDate(d.date)}</span>
            <div className="flex-1 h-5 rounded bg-muted/40 overflow-hidden flex">
              {total > 0 && parts.map((p) =>
                p.v > 0 ? (
                  <div
                    key={p.key}
                    title={`${p.key === "nodata" ? "No data" : p.key.replace("_", " ")}: ${fmtHours(p.v)}`}
                    style={{ width: `${(p.v / total) * 100}%`, ...(p.key === "nodata" ? NO_DATA_STYLE : { background: (STATE_COLORS as any)[p.key] }) }}
                  />
                ) : null,
              )}
            </div>
            <span className="w-24 text-xs text-muted-foreground tabular-nums text-right shrink-0">
              {total > 0 ? `${fmtHours(d.available + d.onCall + d.busy)} logged in` : "—"}
            </span>
          </div>
        );
      })}
    </div>
  );
}
