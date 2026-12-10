import { useWebSocket } from "@/hooks/useWebSocket";
import { KPIStrip } from "@/components/KPIStrip";
import { AppTopBar } from "@/components/AppTopBar";
import { TeamSortControl, TeamSummaryRow } from "@/components/TeamSummaryRow";
import { useBoardSentiment } from "@/components/SentimentStrip";
import { useTeamSortMode } from "@/hooks/useTeamSortMode";
import { useState, useEffect, useMemo } from "react";
import type { TeamSummary } from "@shared/schema";
import { boardKey } from "@shared/boards";
import { aggregateTeamStats, buildTeamRow, sortTeamRows } from "@/lib/teamStats";

interface EnabledTeam {
  teamId: string;
  teamName: string;
  slaAnswerSeconds: number | null;
}

interface TeamBoardProps {
  customerId: string;
}

export default function TeamBoard({ customerId }: TeamBoardProps) {
  const { connected, customerName, teams, teamStatsMap, stats, lastEvent } = useWebSocket(customerId);
  const [sortMode, setSortMode] = useTeamSortMode();
  // Per-team negative call counts; refetched whenever a user's sentiment changes.
  const [sentimentVersion, setSentimentVersion] = useState(0);
  useEffect(() => {
    if (lastEvent?.type === "agent.sentiment" || lastEvent?.type === "reset") setSentimentVersion((n) => n + 1);
  }, [lastEvent]);
  const sentiment = useBoardSentiment(
    `/api/customers/${encodeURIComponent(customerId)}/all-teams/sentiment`,
    sentimentVersion,
  );
  const [enabledTeams, setEnabledTeams] = useState<EnabledTeam[]>([]);
  const [teamsLoading, setTeamsLoading] = useState(true);

  useEffect(() => {
    setTeamsLoading(true);
    fetch(`/api/customers/${customerId}/teams`)
      .then((res) => res.json())
      .then((data: EnabledTeam[]) => {
        if (Array.isArray(data)) setEnabledTeams(data);
        setTeamsLoading(false);
      })
      .catch(() => {
        setTeamsLoading(false);
      });
  }, [customerId]);

  const teamRows = useMemo(() => {
    const wsTeamMap = new Map<string, TeamSummary>();
    for (const t of teams) {
      wsTeamMap.set(t.id, t);
    }

    const rows = enabledTeams.map((et) =>
      buildTeamRow({
        teamId: et.teamId,
        teamName: et.teamName,
        summary: wsTeamMap.get(et.teamId),
        stats: teamStatsMap[et.teamId],
        slaAnswerSeconds: et.slaAnswerSeconds,
        negative: sentiment?.negativeByTeam[et.teamId],
      }),
    );
    return sortTeamRows(rows, sortMode);
  }, [enabledTeams, teams, teamStatsMap, sentiment, sortMode]);

  const aggregatedStats = useMemo(
    () => aggregateTeamStats(enabledTeams.map((t) => t.teamId), teamStatsMap),
    [enabledTeams, teamStatsMap],
  );

  const [companyName, setCompanyName] = useState("Your Company Name");

  useEffect(() => {
    fetch(`/api/customers/${customerId}`)
      .then((res) => res.json())
      .then((data) => { if (data?.companyName) setCompanyName(data.companyName); })
      .catch(() => {});
  }, [customerId]);

  const displayName = customerName ? `${companyName} - ${customerName}` : companyName;

  useEffect(() => {
    document.title = displayName;
  }, [displayName]);

  return (
    <div className="flex flex-col h-screen bg-background overflow-hidden">
      <AppTopBar
        title={displayName}
        titleTestId="text-customer-name"
        subtitle="All teams"
        connected={connected}
        boardKey={boardKey({ kind: "teams", customerId })}
      />

      <main className="flex-1 overflow-auto p-4 flex flex-col gap-4">
        <KPIStrip stats={aggregatedStats} queueInTopRow callsInQueue={stats.callsInQueue ?? 0} />

        <div className="flex items-center justify-end">
          <TeamSortControl mode={sortMode} onChange={setSortMode} />
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-2" data-testid="team-board-grid">
          {teamRows.map((team) => (
            <TeamSummaryRow key={team.teamId} customerId={customerId} team={team} />
          ))}
          {teamsLoading && (
            <div className="col-span-2 py-12 text-center text-sm text-muted-foreground bg-card rounded-md">
              Loading teams...
            </div>
          )}
          {!teamsLoading && teamRows.length === 0 && (
            <div className="col-span-2 py-12 text-center text-sm text-muted-foreground bg-card rounded-md">
              No enabled teams found. Teams are managed in the admin panel.
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
