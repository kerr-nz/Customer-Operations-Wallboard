import { useWebSocket } from "@/hooks/useWebSocket";
import { KPIStrip } from "@/components/KPIStrip";
import { SentimentStrip, useBoardSentiment } from "@/components/SentimentStrip";
import { useEnlightenUrl } from "@/hooks/useEnlightenUrl";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { AppTopBar } from "@/components/AppTopBar";
import { TeamSortControl, TeamSummaryRow } from "@/components/TeamSummaryRow";
import { useTeamSortMode } from "@/hooks/useTeamSortMode";
import { Users, ArrowLeft, Loader2, BarChart3 } from "lucide-react";
import { useState, useEffect, useMemo } from "react";
import { Link } from "wouter";
import { boardKey } from "@shared/boards";
import { pickTeamDisplayName } from "@shared/teamNames";
import type { TeamStats, CallData } from "@shared/schema";
import { aggregateTeamStats, buildTeamRow, sortTeamRows } from "@/lib/teamStats";

interface GroupData {
  id: number;
  customerId: string;
  name: string;
  slug: string;
  teams: { teamId: string; teamName: string; slaAnswerSeconds: number | null }[];
  teamStats: Record<string, TeamStats>;
  recentCalls: CallData[];
}

interface GroupWallboardProps {
  customerId: string;
  groupSlug: string;
}

export default function GroupWallboard({ customerId, groupSlug }: GroupWallboardProps) {
  const { connected, customerName, teams, teamStatsMap, lastEvent } = useWebSocket(customerId);
  // Refetch the sentiment strip whenever a user's sentiment changes.
  const [sentimentVersion, setSentimentVersion] = useState(0);
  useEffect(() => {
    if (lastEvent?.type === "agent.sentiment" || lastEvent?.type === "reset") setSentimentVersion((n) => n + 1);
  }, [lastEvent]);
  const sentiment = useBoardSentiment(
    `/api/customers/${encodeURIComponent(customerId)}/groups/${encodeURIComponent(groupSlug)}/sentiment`,
    sentimentVersion,
  );
  const enlightenUrl = useEnlightenUrl(customerId);
  const [sortMode, setSortMode] = useTeamSortMode();
  const [group, setGroup] = useState<GroupData | null>(null);
  const [initialTeamStats, setInitialTeamStats] = useState<Record<string, TeamStats>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setLoading(true);
    setError(null);
    fetch(`/api/customers/${customerId}/groups/${groupSlug}`)
      .then((res) => {
        if (!res.ok) throw new Error("Group not found");
        return res.json();
      })
      .then((data: GroupData) => {
        setGroup(data);
        setInitialTeamStats(data.teamStats || {});
        setLoading(false);
      })
      .catch((err) => {
        setError(err.message);
        setLoading(false);
      });
  }, [customerId, groupSlug]);

  const groupTeamIds = useMemo(() => {
    if (!group) return [] as string[];
    return group.teams.map((t) => t.teamId);
  }, [group]);

  const mergedTeamStats = useMemo(() => {
    const merged = { ...initialTeamStats };
    for (const tid of groupTeamIds) {
      if (teamStatsMap[tid]) {
        merged[tid] = teamStatsMap[tid];
      }
    }
    return merged;
  }, [initialTeamStats, teamStatsMap, groupTeamIds]);

  const aggregatedStats = useMemo(() => {
    return aggregateTeamStats(groupTeamIds, mergedTeamStats);
  }, [groupTeamIds, mergedTeamStats]);


  const filteredTeams = useMemo(() => {
    if (!group) return [];
    const wsTeamMap = new Map(teams.map((t) => [t.id, t]));
    const rows = group.teams.map((gt) => {
      const ws = wsTeamMap.get(gt.teamId);
      return buildTeamRow({
        teamId: gt.teamId,
        teamName: pickTeamDisplayName(gt.teamId, ws?.displayName, gt.teamName),
        summary: ws,
        stats: mergedTeamStats[gt.teamId],
        slaAnswerSeconds: gt.slaAnswerSeconds,
        negative: sentiment?.negativeByTeam[gt.teamId],
      });
    });
    return sortTeamRows(rows, sortMode);
  }, [group, teams, mergedTeamStats, sentiment, sortMode]);

  if (loading) {
    return (
      <div className="flex items-center justify-center h-screen bg-background">
        <Loader2 className="w-6 h-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (error || !group) {
    return (
      <div className="flex flex-col items-center justify-center h-screen bg-background gap-4">
        <p className="text-muted-foreground">{error || "Group not found"}</p>
        <Link href={`/${customerId}`}>
          <Button variant="outline" data-testid="button-back-to-dashboard">
            <ArrowLeft className="w-4 h-4 mr-2" />
            Back to Dashboard
          </Button>
        </Link>
      </div>
    );
  }

  const displayName = customerName
    ? `${customerName} - ${group.name}`
    : group.name;

  return (
    <div className="flex flex-col h-screen bg-background overflow-hidden">
      <AppTopBar
        title={displayName}
        titleTestId="text-group-name"
        subtitle="Group Wallboard"
        connected={connected}
        boardKey={boardKey({ kind: "group", customerId, groupId: group.id })}
      />

      <main className="flex-1 overflow-auto p-4 flex flex-col gap-4">
        <KPIStrip stats={aggregatedStats} showRinging />
        <SentimentStrip totals={sentiment} enlightenUrl={enlightenUrl} />

        <Card className="p-4 flex flex-col gap-3" data-testid="group-team-nav">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Users className="w-4 h-4 text-muted-foreground" />
              <h3 className="text-xs font-medium text-muted-foreground uppercase tracking-wider">
                {group.name} Teams ({filteredTeams.length})
              </h3>
            </div>
            <div className="flex flex-wrap items-center justify-end gap-2">
              <TeamSortControl mode={sortMode} onChange={setSortMode} />
              <Link href={`/${customerId}/group/${groupSlug}/agents`}>
                <Button size="sm" variant="outline" className="gap-1.5" data-testid="link-agent-performance">
                  <BarChart3 className="w-3.5 h-3.5" />
                  Agent performance
                </Button>
              </Link>
            </div>
          </div>
          {filteredTeams.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No team data available yet. Teams will appear here as activity comes in.
            </p>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2" data-testid="group-team-grid">
              {filteredTeams.map((team) => (
                <TeamSummaryRow key={team.teamId} customerId={customerId} team={team} />
              ))}
            </div>
          )}
        </Card>

      </main>
    </div>
  );
}
