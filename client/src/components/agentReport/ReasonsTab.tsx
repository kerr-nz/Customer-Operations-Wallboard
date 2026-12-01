import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { Card } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Loader2 } from "lucide-react";
import { STATE_COLORS, busyShade, fmtDuration, fmtHours, presetRange, type Preset } from "@/lib/agentReport";
import { EmptyState, FilterField, KpiTile, RangePicker, RetentionNote, SectionTitle } from "./common";
import type { GroupTeam, ReasonRow, ReasonsResponse } from "./types";

export function ReasonsTab(props: {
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
}) {
  const range = presetRange(props.preset, props.today, props.custom);
  const qs = new URLSearchParams({ from: range.from, to: range.to, ...(props.teamId ? { teamId: props.teamId } : {}) });
  const { data, isLoading, isError } = useQuery<ReasonsResponse>({ queryKey: [`${props.base}/reasons?${qs}`], staleTime: 30_000 });

  const busyOrder = useMemo(() => (data?.busy || []).map((r) => r.code), [data]);
  const busyTotal = (data?.busy || []).reduce((n, r) => n + r.seconds, 0);
  const offlineTotal = (data?.offline || []).reduce((n, r) => n + r.seconds, 0);
  const usedBusy = (data?.busy || []).filter((r) => r.count > 0 || r.seconds > 0).length;

  return (
    <div className="flex flex-col gap-4">
      <Card className="p-4 flex flex-wrap items-end gap-4">
        <RangePicker preset={props.preset} onPreset={props.onPreset} custom={props.custom} onCustom={props.onCustom} today={props.today} minDate={props.minDate} />
        {!props.lockTeam && (
        <FilterField label="Team">
          <Select value={props.teamId || "all"} onValueChange={(v) => props.onTeam(v === "all" ? "" : v)}>
            <SelectTrigger className="h-8 w-[180px] text-xs" data-testid="select-reasons-team"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All teams on this board</SelectItem>
              {props.teams.map((t) => <SelectItem key={t.teamId} value={t.teamId}>{t.teamName}</SelectItem>)}
            </SelectContent>
          </Select>
        </FilterField>
        )}
        <div className="ml-auto self-center">
          <RetentionNote>Daily summaries kept for 1 year</RetentionNote>
        </div>
      </Card>

      {isLoading && <div className="flex justify-center py-10"><Loader2 className="w-5 h-5 animate-spin text-muted-foreground" /></div>}
      {isError && <EmptyState>Couldn't load reasons for this range.</EmptyState>}

      {data && (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <KpiTile testId="kpi-busy-total" label="Busy (other) time" color={STATE_COLORS.busy} value={fmtHours(busyTotal)} hint={`${data.agentCount} agents in scope`} />
            <KpiTile testId="kpi-busy-reasons" label="Busy reasons used" color={STATE_COLORS.busy} value={String(usedBusy)} hint={`${data.busy.length} known`} />
            <KpiTile testId="kpi-oncall-total" label="On a call" color={STATE_COLORS.on_call} value={fmtHours(data.onCall.seconds)} hint="Not counted as a busy reason" />
            <KpiTile testId="kpi-offline-total" label="Offline time" color={STATE_COLORS.offline} value={fmtHours(offlineTotal)} hint={`${data.offline.filter((r) => r.seconds > 0).length} offline reasons used`} />
          </div>

          <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
            <Card className="p-0 overflow-hidden">
              <div className="px-4 pt-4"><SectionTitle>Busy reasons</SectionTitle></div>
              <ReasonTable rows={data.busy} busyOrder={busyOrder} total={busyTotal} testId="table-busy-reasons" />
            </Card>
            <Card className="p-0 overflow-hidden">
              <div className="px-4 pt-4"><SectionTitle>Offline reasons</SectionTitle></div>
              <ReasonTable rows={data.offline} total={offlineTotal} color={STATE_COLORS.offline} testId="table-offline-reasons" />
            </Card>
          </div>

          <Card className="p-4">
            <SectionTitle right={<span className="text-xs text-muted-foreground">An agent in two teams counts in both rows here</span>}>
              Busy time by team
            </SectionTitle>
            {data.byTeam.every((t) => t.reasons.length === 0) ? (
              <EmptyState>No busy time recorded in this range.</EmptyState>
            ) : (
              <div className="flex flex-col gap-2" data-testid="chart-busy-by-team">
                {data.byTeam.map((t) => {
                  const total = t.reasons.reduce((n, r) => n + r.seconds, 0);
                  return (
                    <div key={t.teamId} className="flex items-center gap-3">
                      <span className="w-36 text-xs truncate shrink-0">{t.teamName}</span>
                      <div className="flex-1 h-5 rounded bg-muted/40 overflow-hidden flex">
                        {t.reasons.map((r) => (
                          <div
                            key={r.code}
                            title={`${r.label}: ${fmtHours(r.seconds)}`}
                            style={{ width: `${total > 0 ? (r.seconds / total) * 100 : 0}%`, background: busyShade(r.code, busyOrder) }}
                          />
                        ))}
                      </div>
                      <span className="w-14 text-xs text-muted-foreground tabular-nums text-right shrink-0">{fmtHours(total)}</span>
                    </div>
                  );
                })}
                <div className="flex flex-wrap gap-x-4 gap-y-1 mt-2">
                  {data.busy.filter((r) => r.seconds > 0).map((r) => (
                    <span key={r.code} className="flex items-center gap-1.5 text-xs text-muted-foreground">
                      <span className="w-3 h-3 rounded-sm" style={{ background: busyShade(r.code, busyOrder) }} />
                      {r.label}
                    </span>
                  ))}
                </div>
              </div>
            )}
          </Card>
        </>
      )}
    </div>
  );
}

function ReasonTable({ rows, busyOrder, total, color, testId }: { rows: ReasonRow[]; busyOrder?: string[]; total: number; color?: string; testId: string }) {
  if (!rows.length) return <EmptyState>No reasons recorded yet.</EmptyState>;
  const groups: { title: string; list: ReasonRow[] }[] = [
    { title: "Set by System", list: rows.filter((r) => r.source === "system") },
    { title: "Set by Agent", list: rows.filter((r) => r.source === "agent") },
    { title: "Without a reason", list: rows.filter((r) => !r.code) },
  ].filter((g) => g.list.length);
  return (
    <table className="w-full text-sm" data-testid={testId}>
      <thead className="border-y bg-muted/30">
        <tr className="text-[11px] uppercase tracking-wider text-muted-foreground">
          <th className="px-3 py-2 text-left font-medium">Reason</th>
          <th className="px-3 py-2 text-right font-medium">Total time</th>
          <th className="px-3 py-2 text-right font-medium">Times</th>
          <th className="px-3 py-2 text-right font-medium">Avg</th>
          <th className="px-3 py-2 text-right font-medium">Agents</th>
        </tr>
      </thead>
      {groups.map((g) => (
        <tbody key={g.title}>
          <tr><td colSpan={5} className="px-3 pt-3 pb-1 text-[11px] uppercase tracking-wider text-muted-foreground">{g.title}</td></tr>
          {g.list.map((r) => (
            <tr key={r.code || "none"} className={`border-b last:border-0 ${r.seconds === 0 && r.count === 0 ? "opacity-50" : ""}`}>
              <td className="px-3 py-2">
                <div className="flex items-center gap-2">
                  <span className="w-2.5 h-2.5 rounded-sm shrink-0" style={{ background: color || busyShade(r.code, busyOrder || []) }} />
                  <div className="min-w-0">
                    <div className="text-xs">{r.label}</div>
                    {r.code && <div className="font-mono text-[10px] text-muted-foreground">{r.code}</div>}
                  </div>
                </div>
                {total > 0 && r.seconds > 0 && (
                  <div className="h-1 rounded bg-muted/40 mt-1.5 ml-[18px] overflow-hidden">
                    <div className="h-full" style={{ width: `${(r.seconds / total) * 100}%`, background: color || busyShade(r.code, busyOrder || []) }} />
                  </div>
                )}
              </td>
              <td className="px-3 py-2 text-right tabular-nums text-xs">{!r.seconds ? "—" : r.seconds < 3600 ? fmtDuration(r.seconds) : fmtHours(r.seconds)}</td>
              <td className="px-3 py-2 text-right tabular-nums text-xs">{r.count || "—"}</td>
              <td className="px-3 py-2 text-right tabular-nums text-xs">{fmtDuration(r.avgSeconds)}</td>
              <td className="px-3 py-2 text-right tabular-nums text-xs">{r.agents || "—"}</td>
            </tr>
          ))}
        </tbody>
      ))}
    </table>
  );
}
