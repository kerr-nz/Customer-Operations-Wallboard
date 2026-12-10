import { Card } from "@/components/ui/card";
import type { DailyStats } from "@shared/schema";
import { SmilePlus, Meh, Frown, ExternalLink } from "lucide-react";
import { buildEnlightenExploreUrl } from "@shared/enlighten";

interface SentimentPanelProps {
  stats: DailyStats;
  /** Enlighten base address; when null/empty the Triage/Review buttons are hidden. */
  enlightenUrl?: string | null;
}

export function SentimentPanel({ stats, enlightenUrl }: SentimentPanelProps) {
  const positiveLink = enlightenUrl ? buildEnlightenExploreUrl(enlightenUrl, "positive") : null;
  const negativeLink = enlightenUrl ? buildEnlightenExploreUrl(enlightenUrl, "negative") : null;
  const total = stats.positive + stats.neutral + stats.negative;
  const positivePct = total > 0 ? Math.round((stats.positive / total) * 100) : 0;
  const neutralPct = total > 0 ? Math.round((stats.neutral / total) * 100) : 0;
  const negativePct = total > 0 ? Math.round((stats.negative / total) * 100) : 0;

  return (
    <Card className="p-4 flex flex-col gap-4" data-testid="sentiment-panel">
      <h3 className="text-xs font-medium text-muted-foreground uppercase tracking-wider">
        Sentiment Analysis
      </h3>

      <div className="flex flex-col gap-3">
        <SentimentRow
          label="Positive"
          count={stats.positive}
          percentage={positivePct}
          icon={<SmilePlus className="w-4 h-4" />}
          color="text-emerald-500 dark:text-emerald-400"
          barColor="bg-emerald-500"
          link={positiveLink ? { href: positiveLink, label: "Review", testId: "link-enlighten-positive" } : undefined}
        />
        <SentimentRow
          label="Neutral"
          count={stats.neutral}
          percentage={neutralPct}
          icon={<Meh className="w-4 h-4" />}
          color="text-sky-500 dark:text-sky-400"
          barColor="bg-sky-500"
        />
        <SentimentRow
          label="Negative"
          count={stats.negative}
          percentage={negativePct}
          icon={<Frown className="w-4 h-4" />}
          color="text-rose-500 dark:text-rose-400"
          barColor="bg-rose-500"
          link={negativeLink ? { href: negativeLink, label: "Triage", testId: "link-enlighten-negative" } : undefined}
        />
      </div>

      {total === 0 && (
        <p className="text-xs text-muted-foreground text-center py-2">
          No sentiment data yet
        </p>
      )}
    </Card>
  );
}

interface SentimentRowProps {
  label: string;
  count: number;
  percentage: number;
  icon: React.ReactNode;
  color: string;
  barColor: string;
  link?: { href: string; label: string; testId: string };
}

function SentimentRow({
  label,
  count,
  percentage,
  icon,
  color,
  barColor,
  link,
}: SentimentRowProps) {
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center justify-between gap-2">
        <div className={`flex items-center gap-2 ${color}`}>
          {icon}
          <span className="text-sm font-medium">{label}</span>
        </div>
        <div className="flex items-center gap-2">
          {link && (
            <a
              href={link.href}
              target="_blank"
              rel="noopener noreferrer"
              title={`Open today's ${label.toLowerCase()} calls in Enlighten`}
              className={`inline-flex items-center gap-1 h-6 px-2 rounded-md border border-border bg-muted/40 text-[11px] font-medium leading-none transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring ${
                count === 0 ? "text-muted-foreground opacity-60" : "text-foreground/80"
              }`}
              data-testid={link.testId}
            >
              {link.label}
              <ExternalLink className="w-3 h-3" />
            </a>
          )}
          <span className="text-sm font-semibold tabular-nums">{count}</span>
          <span className="text-xs text-muted-foreground tabular-nums w-8 text-right">
            {percentage}%
          </span>
        </div>
      </div>
      <div className="h-1.5 rounded-full bg-muted overflow-hidden">
        <div
          className={`h-full rounded-full ${barColor} transition-all duration-700 ease-out`}
          style={{ width: `${percentage}%` }}
        />
      </div>
    </div>
  );
}
