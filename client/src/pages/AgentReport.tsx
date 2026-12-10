import { useMemo, useState, useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { useLocation, useSearch } from "wouter";
import { AppTopBar } from "@/components/AppTopBar";
import { Badge } from "@/components/ui/badge";
import { Loader2, Lock } from "lucide-react";
import { addDays, presetRange, type Preset } from "@/lib/agentReport";
import { buildReportUrl, parseReportView, upgradeLegacyQuery, type ReportTab, type ReportView } from "@/lib/agentReportUrl";
import { useEnlightenUrl } from "@/hooks/useEnlightenUrl";
import { SummaryTab } from "@/components/agentReport/SummaryTab";
import { AgentDayTab } from "@/components/agentReport/AgentDayTab";
import { ReasonsTab } from "@/components/agentReport/ReasonsTab";
import type { SummaryResponse } from "@/components/agentReport/types";

type Tab = ReportTab;

/** The report covers either a sub-wallboard (group) or one team. */
export type AgentReportScope = { kind: "group"; groupSlug: string } | { kind: "team"; teamId: string };

export default function AgentReport({
  customerId,
  scope,
  subpath = "",
}: {
  customerId: string;
  scope: AgentReportScope;
  /** Part of the URL after /agents, e.g. "reasons" or "agent/<userId>". */
  subpath?: string;
}) {
  const customerQuery = useQuery<{ name?: string }>({ queryKey: [`/api/customers/${customerId}`], staleTime: 60_000 });
  const companyName = customerQuery.data?.name || "";
  const enlightenUrl = useEnlightenUrl(customerId);
  const [, navigate] = useLocation();
  const search = useSearch();

  const basePath =
    scope.kind === "team"
      ? `/${customerId}/team/${encodeURIComponent(scope.teamId)}/agents`
      : `/${customerId}/group/${scope.groupSlug}/agents`;

  // Everything on screen comes from the URL; every click writes a new URL.
  // Clicks push a history entry (so Back steps back); typing in date boxes
  // and re-sorting replace the current one.
  const view = useMemo(() => parseReportView(subpath, search), [subpath, search]);
  const go = (patch: Partial<ReportView>, opts: { replace?: boolean } = {}) =>
    navigate(buildReportUrl(basePath, { ...view, ...patch }), opts);

  // Old ?tab=day&agent=… links: rewrite in place to the new URL shape.
  useEffect(() => {
    const upgraded = upgradeLegacyQuery(search);
    if (upgraded) {
      navigate(buildReportUrl(basePath, parseReportView(upgraded.subpath, upgraded.search)), { replace: true });
    }
  }, [search, basePath, navigate]);

  const { tab, preset } = view;
  const custom = { from: view.from, to: view.to };
  const teamId = view.team;
  const summaryAgentId = view.agent;
  const [today, setToday] = useState<string | null>(null);

  const range = today ? presetRange(preset, today, custom.from ? custom : { from: today, to: today }) : null;
  const isTeam = scope.kind === "team";
  const base = isTeam
    ? `/api/customers/${customerId}/teams/${encodeURIComponent(scope.teamId)}/agent-report`
    : `/api/customers/${customerId}/groups/${scope.groupSlug}/agent-report`;

  // The agent list and group info come from the summary for the current range.
  const listQs = new URLSearchParams(range ? { from: range.from, to: range.to } : {}).toString();
  const listQuery = useQuery<SummaryResponse>({
    queryKey: [`${base}/summary?${listQs}`],
    staleTime: 30_000,
  });

  useEffect(() => {
    if (listQuery.data?.today && listQuery.data.today !== today) setToday(listQuery.data.today);
  }, [listQuery.data?.today, today]);

  const group = listQuery.data?.group;
  const tz = listQuery.data?.timezone || "UTC";

  const openAgentDay = (userId: string, date?: string) => {
    go({ tab: "day", userId, date: date || range?.to || today });
  };
  const switchTab = (t: Tab) => {
    if (t === tab) return;
    if (t === "day") {
      // Reopen the last agent you looked at, else the filtered agent, else the first one.
      const userId = view.userId || summaryAgentId || listQuery.data?.allAgents[0]?.userId || null;
      go({ tab: "day", userId, date: view.date || (range ? range.to : null) });
    } else {
      go({ tab: t });
    }
  };
  const onPreset = (p: Preset) => {
    if (p === preset) return;
    if (p === "custom") {
      const r = range || { from: today!, to: today! };
      go({ preset: "custom", from: r.from, to: r.to });
    } else {
      go({ preset: p, from: "", to: "" });
    }
  };
  const onCustom = (r: { from: string; to: string }) => {
    if (!r.from || !r.to) return;
    go({ preset: "custom", from: r.from <= r.to ? r.from : r.to, to: r.from <= r.to ? r.to : r.from }, { replace: true });
  };

  const tabs = useMemo(
    () =>
      [
        { value: "summary" as Tab, label: "Team summary" },
        { value: "day" as Tab, label: "Agent day" },
        { value: "reasons" as Tab, label: "Reasons" },
      ],
    [],
  );

  if (listQuery.isError) {
    return (
      <div className="flex items-center justify-center h-screen bg-background">
        <p className="text-muted-foreground" data-testid="text-report-error">
          {String((listQuery.error as Error)?.message || "").startsWith("404") ? (isTeam ? "Team not found" : "Sub-wallboard not found") : "Couldn't load the report"}
        </p>
      </div>
    );
  }

  if (!listQuery.data || !today || !group) {
    return (
      <div className="flex items-center justify-center h-screen bg-background">
        <Loader2 className="w-6 h-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  const title = companyName ? `${companyName} - ${group.name}` : group.name;
  const minDate = addDays(today, -listQuery.data.summaryRetentionDays);

  return (
    <div className="flex flex-col h-screen bg-background overflow-hidden">
      <AppTopBar title={title} titleTestId="text-report-title" subtitle="Agent performance" />
      <main className="flex-1 overflow-auto p-4 flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <nav className="inline-flex rounded-lg border bg-card p-0.5" data-testid="nav-report-tabs">
            {tabs.map((t) => (
              <button
                key={t.value}
                type="button"
                onClick={() => switchTab(t.value)}
                className={`px-3 py-1.5 text-sm rounded-md transition-colors ${
                  tab === t.value ? "bg-secondary text-foreground font-medium" : "text-muted-foreground hover:text-foreground"
                }`}
                data-testid={`tab-${t.value}`}
              >
                {t.label}
              </button>
            ))}
          </nav>
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            {!isTeam && (
              <span>
                Teams on this board: {group.teams.map((t) => t.teamName).join(", ") || "none"}
              </span>
            )}
            <Badge variant="outline" className="gap-1 text-[10px]">
              <Lock className="w-3 h-3" /> Login required
            </Badge>
          </div>
        </div>

        {tab === "summary" && (
          <SummaryTab
            base={base}
            today={today}
            minDate={minDate}
            preset={preset}
            onPreset={onPreset}
            custom={custom.from ? custom : { from: today, to: today }}
            onCustom={onCustom}
            teamId={teamId}
            onTeam={(t) => go({ team: t })}
            teams={group.teams}
            lockTeam={isTeam}
            agentId={summaryAgentId}
            onAgent={(a) => go({ agent: a })}
            statusFilter={view.status || "all"}
            onStatusFilter={(st) => go({ status: st === "all" ? "" : st })}
            sort={view.sort}
            onSort={(so) => go({ sort: so }, { replace: true })}
            onOpenAgent={openAgentDay}
            enlightenUrl={enlightenUrl}
          />
        )}
        {tab === "day" && (
          <AgentDayTab
            base={base}
            today={today}
            minDate={minDate}
            agents={listQuery.data.allAgents}
            teams={group.teams}
            userId={view.userId || listQuery.data.allAgents[0]?.userId || null}
            date={view.date && view.date <= today ? view.date : today}
            onChange={(u, d, opts) => go({ tab: "day", userId: u, date: d }, opts)}
            timezone={tz}
          />
        )}
        {tab === "reasons" && (
          <ReasonsTab
            base={base}
            today={today}
            minDate={minDate}
            preset={preset}
            onPreset={onPreset}
            custom={custom.from ? custom : { from: today, to: today }}
            onCustom={onCustom}
            teamId={teamId}
            onTeam={(t) => go({ team: t })}
            teams={group.teams}
            lockTeam={isTeam}
          />
        )}
      </main>
    </div>
  );
}
