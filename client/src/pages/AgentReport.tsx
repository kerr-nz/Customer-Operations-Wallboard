import { useMemo, useState, useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { useLocation } from "wouter";
import { WallboardHeader } from "@/components/WallboardHeader";
import { CompanyLogo } from "@/components/CompanyLogo";
import { Badge } from "@/components/ui/badge";
import { Loader2, Lock } from "lucide-react";
import { useBackNav } from "@/lib/nav";
import { addDays, presetRange, type Preset } from "@/lib/agentReport";
import { SummaryTab } from "@/components/agentReport/SummaryTab";
import { AgentDayTab } from "@/components/agentReport/AgentDayTab";
import { ReasonsTab } from "@/components/agentReport/ReasonsTab";
import type { SummaryResponse } from "@/components/agentReport/types";

type Tab = "summary" | "day" | "reasons";

export default function AgentReport({ customerId, groupSlug }: { customerId: string; groupSlug: string }) {
  const [, navigate] = useLocation();
  const { showBack, goBack } = useBackNav();
  const customerQuery = useQuery<{ name?: string }>({ queryKey: [`/api/customers/${customerId}`], staleTime: 60_000 });
  const companyName = customerQuery.data?.name || "";
  const [logoUrl, setLogoUrl] = useState<string | null>(null);

  // Optional deep link: ?tab=day&agent=<userId>&date=YYYY-MM-DD
  const initial = useMemo(() => new URLSearchParams(window.location.search), []);
  const initialTab = initial.get("tab");
  const [tab, setTab] = useState<Tab>(
    initialTab === "day" || initialTab === "reasons" ? initialTab : "summary",
  );
  const [preset, setPreset] = useState<Preset>("today");
  const [custom, setCustom] = useState<{ from: string; to: string }>({ from: "", to: "" });
  const [teamId, setTeamId] = useState("");
  const [today, setToday] = useState<string | null>(null);
  const [dayAgent, setDayAgent] = useState<string | null>(initial.get("agent"));
  const [dayDate, setDayDate] = useState<string | null>(
    /^\d{4}-\d{2}-\d{2}$/.test(initial.get("date") || "") ? initial.get("date") : null,
  );

  useEffect(() => {
    fetch("/api/public/settings")
      .then((r) => r.json())
      .then((d) => setLogoUrl(d?.logoUrl || null))
      .catch(() => {});
  }, []);

  const range = today ? presetRange(preset, today, custom.from ? custom : { from: today, to: today }) : null;
  const base = `/api/customers/${customerId}/groups/${groupSlug}/agent-report`;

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
    setDayAgent(userId);
    setDayDate(date || range?.to || today);
    setTab("day");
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
          {String((listQuery.error as Error)?.message || "").startsWith("404") ? "Sub-wallboard not found" : "Couldn't load the report"}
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
      <WallboardHeader
        logo={<CompanyLogo logoUrl={logoUrl} size={32} />}
        title={title}
        titleTestId="text-report-title"
        subtitle="Agent performance"
        connected={true}
        hideConnection
        showBack={showBack}
        onBack={() => goBack(navigate)}
      />
      <main className="flex-1 overflow-auto p-4 flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <nav className="inline-flex rounded-lg border bg-card p-0.5" data-testid="nav-report-tabs">
            {tabs.map((t) => (
              <button
                key={t.value}
                type="button"
                onClick={() => setTab(t.value)}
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
            <span>
              Teams on this board: {group.teams.map((t) => t.teamName).join(", ") || "none"}
            </span>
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
            onPreset={(p) => {
              if (p === "custom" && !custom.from && range) setCustom(range);
              setPreset(p);
            }}
            custom={custom.from ? custom : { from: today, to: today }}
            onCustom={setCustom}
            teamId={teamId}
            onTeam={setTeamId}
            teams={group.teams}
            onOpenAgent={openAgentDay}
          />
        )}
        {tab === "day" && (
          <AgentDayTab
            base={base}
            today={today}
            minDate={minDate}
            agents={listQuery.data.allAgents}
            teams={group.teams}
            userId={dayAgent || listQuery.data.allAgents[0]?.userId || null}
            date={dayDate || today}
            onChange={(u, d) => {
              setDayAgent(u);
              setDayDate(d);
            }}
            timezone={tz}
          />
        )}
        {tab === "reasons" && (
          <ReasonsTab
            base={base}
            today={today}
            minDate={minDate}
            preset={preset}
            onPreset={(p) => {
              if (p === "custom" && !custom.from && range) setCustom(range);
              setPreset(p);
            }}
            custom={custom.from ? custom : { from: today, to: today }}
            onCustom={setCustom}
            teamId={teamId}
            onTeam={setTeamId}
            teams={group.teams}
          />
        )}
      </main>
    </div>
  );
}
