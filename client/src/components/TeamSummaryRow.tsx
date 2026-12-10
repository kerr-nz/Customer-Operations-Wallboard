import { Link } from "wouter";
import {
  Users, UserCheck, ArrowRight, Clock, BellRing, Headphones, CheckCircle, Frown,
  ArrowDownWideNarrow,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { SENTIMENT_STYLES } from "@/components/SentimentPanel";
import {
  capacityReason, formatWaitTime, slaCardClass,
  type CapacityStatus, type TeamRowData, type TeamSortMode,
} from "@/lib/teamStats";

const CAPACITY_BADGE: Record<CapacityStatus, { badge: string; icon: string }> = {
  ok: { badge: "", icon: "text-emerald-500" },
  low: { badge: "bg-amber-500/15 text-amber-600 dark:text-amber-400 border-amber-500/40", icon: "text-amber-500" },
  critical: { badge: "bg-red-500/15 text-red-600 dark:text-red-400 border-red-500/40", icon: "text-red-500" },
};

/**
 * One team's summary row, shared by the All Teams board and the Group
 * wallboard: ringing, talking, completed, negative calls, SLA wait time and
 * availability (coloured for capacity problems), linking to the team page.
 */
export function TeamSummaryRow({ customerId, team }: { customerId: string; team: TeamRowData }) {
  const id = team.teamId;
  const cap = CAPACITY_BADGE[team.capacity];
  const reason = capacityReason(team, team.capacity);
  return (
    <Link href={`/${customerId}/team/${id}`} data-testid={`link-team-${id}`}>
      <div
        className={`flex items-center justify-between gap-3 px-4 py-3 bg-card rounded-md hover-elevate active-elevate-2 cursor-pointer ${slaCardClass(team.slaStatus)}`}
        data-testid={`team-row-${id}`}
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <Users className="w-4 h-4 text-muted-foreground flex-shrink-0" />
          <span className="text-sm font-medium truncate" data-testid={`team-name-${id}`}>{team.teamName}</span>
        </div>
        <div className="flex items-center gap-3 flex-shrink-0">
          <Tooltip>
            <TooltipTrigger asChild>
              <span className="flex items-center gap-1" data-testid={`team-ringing-${id}`}>
                <BellRing className={`w-3 h-3 ${team.ringing > 0 ? "text-sky-500" : "text-muted-foreground"}`} />
                <span className={`text-xs tabular-nums ${team.ringing > 0 ? "text-sky-500 font-medium" : "text-muted-foreground"}`}>{team.ringing}</span>
              </span>
            </TooltipTrigger>
            <TooltipContent>Ringing — waiting to be answered</TooltipContent>
          </Tooltip>
          <Tooltip>
            <TooltipTrigger asChild>
              <span className="flex items-center gap-1" data-testid={`team-inflight-${id}`}>
                <Headphones className={`w-3 h-3 ${team.talking > 0 ? "text-emerald-500" : "text-muted-foreground"}`} />
                <span className={`text-xs tabular-nums ${team.talking > 0 ? "text-emerald-500 font-medium" : "text-muted-foreground"}`}>{team.talking}</span>
              </span>
            </TooltipTrigger>
            <TooltipContent>In flight — agents talking now</TooltipContent>
          </Tooltip>
          <Tooltip>
            <TooltipTrigger asChild>
              <span className="flex items-center gap-1" data-testid={`team-completed-${id}`}>
                <CheckCircle className={`w-3 h-3 ${team.completed > 0 ? "text-chart-1" : "text-muted-foreground"}`} />
                <span className={`text-xs tabular-nums ${team.completed > 0 ? "font-medium" : "text-muted-foreground"}`}>{team.completed}</span>
              </span>
            </TooltipTrigger>
            <TooltipContent>Completed today — finished + missed calls</TooltipContent>
          </Tooltip>
          <Tooltip>
            <TooltipTrigger asChild>
              <span className="flex items-center gap-1" data-testid={`team-negative-${id}`}>
                <Frown className={`w-3 h-3 ${team.negative > 0 ? SENTIMENT_STYLES.negative.color : "text-muted-foreground"}`} />
                <span className={`text-xs tabular-nums ${team.negative > 0 ? `${SENTIMENT_STYLES.negative.color} font-medium` : "text-muted-foreground"}`}>{team.negative}</span>
              </span>
            </TooltipTrigger>
            <TooltipContent>Count of negative calls</TooltipContent>
          </Tooltip>
          <Tooltip>
            <TooltipTrigger asChild>
              <span className="flex items-center gap-1" data-testid={`team-wait-time-${id}`}>
                <Clock className={`w-3 h-3 ${team.slaStatus === "breach" ? "text-red-500" : team.slaStatus === "warning" ? "text-amber-500" : "text-muted-foreground"}`} />
                <span className={`text-xs tabular-nums ${team.slaStatus === "breach" ? "text-red-500 font-medium" : team.slaStatus === "warning" ? "text-amber-500" : "text-muted-foreground"}`}>
                  {formatWaitTime(team.avgWaitTime)}
                </span>
              </span>
            </TooltipTrigger>
            <TooltipContent>Avg wait time to answer</TooltipContent>
          </Tooltip>
          <Tooltip>
            <TooltipTrigger asChild>
              <Badge
                variant="secondary"
                className={`text-xs tabular-nums gap-1 ${cap.badge}`}
                data-testid={`team-availability-${id}`}
                data-capacity={team.capacity}
              >
                <UserCheck className={`w-3 h-3 ${cap.icon}`} />
                {team.totalAvailable}/{team.totalMembers}
              </Badge>
            </TooltipTrigger>
            <TooltipContent>
              Team availability — available / assigned
              {reason && <div className="font-medium mt-0.5" data-testid={`team-capacity-reason-${id}`}>{reason}</div>}
            </TooltipContent>
          </Tooltip>
          <ArrowRight className="w-3.5 h-3.5 text-muted-foreground" />
        </div>
      </div>
    </Link>
  );
}

const SORT_LABELS: Record<TeamSortMode, { label: string; title: string }> = {
  priority: { label: "Priority", title: "Teams needing attention first, A–Z within each level" },
  az: { label: "A–Z", title: "Alphabetical" },
  availability: { label: "Availability", title: "Fewest available agents for the live calls first" },
  sentiment: { label: "Sentiment", title: "Most negative calls first" },
};

/** Compact switch for the team list's sort mode. */
export function TeamSortControl({ mode, onChange }: { mode: TeamSortMode; onChange: (m: TeamSortMode) => void }) {
  return (
    <div className="flex items-center gap-1.5" data-testid="team-sort-control">
      <ArrowDownWideNarrow className="w-3.5 h-3.5 text-muted-foreground" aria-hidden />
      <ToggleGroup
        type="single"
        size="sm"
        variant="outline"
        value={mode}
        onValueChange={(v) => { if (v) onChange(v as TeamSortMode); }}
        aria-label="Sort teams"
      >
        {(Object.keys(SORT_LABELS) as TeamSortMode[]).map((m) => (
          <ToggleGroupItem
            key={m}
            value={m}
            title={SORT_LABELS[m].title}
            className="h-7 px-2 text-xs"
            data-testid={`button-team-sort-${m}`}
          >
            {SORT_LABELS[m].label}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
    </div>
  );
}
