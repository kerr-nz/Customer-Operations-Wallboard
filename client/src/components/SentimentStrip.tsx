import { useEffect, useState } from "react";
import { Card } from "@/components/ui/card";
import { SENTIMENT_STYLES, SentimentRow, sentimentPercentages } from "@/components/SentimentPanel";
import { buildEnlightenExploreUrl } from "@shared/enlighten";

export interface SentimentTotals {
  positive: number;
  neutral: number;
  negative: number;
}

export interface BoardSentiment extends SentimentTotals {
  /** Today's counts per user on the board (users with any sentiment only). */
  byUser: Record<string, SentimentTotals>;
  /** Per team on the board: today's negative calls by that team's members. */
  negativeByTeam: Record<string, number>;
}

// Company-level Enlighten buttons: Enlighten limits each person to what they may see.
const STRIP_LINKS = {
  positive: { label: "Review", testId: "link-enlighten-strip-positive" },
  negative: { label: "Triage", testId: "link-enlighten-strip-negative" },
} as const;

/**
 * Full-width sentiment strip for team and group wallboards: the company
 * Sentiment panel's three rows laid out side by side (stacked on narrow
 * screens). Counts are today's calls handled by the users on the board.
 */
export function SentimentStrip({ totals, enlightenUrl }: { totals: SentimentTotals | null; enlightenUrl?: string | null }) {
  const c = totals || { positive: 0, neutral: 0, negative: 0 };
  const pct = sentimentPercentages(c);
  const keys = ["positive", "neutral", "negative"] as const;
  return (
    <Card
      className="p-4 grid grid-cols-1 md:grid-cols-3 gap-4 md:gap-0 md:divide-x divide-border"
      data-testid="sentiment-strip"
      title="Sentiment on today's calls handled by the people on this board"
    >
      {keys.map((k, i) => {
        const linkInfo = k === "neutral" ? null : STRIP_LINKS[k];
        const href = linkInfo && enlightenUrl ? buildEnlightenExploreUrl(enlightenUrl, k as "positive" | "negative") : null;
        return (
          <div key={k} className={i === 0 ? "md:pr-4" : i === 1 ? "md:px-4" : "md:pl-4"}>
            <SentimentRow
              {...SENTIMENT_STYLES[k]}
              count={c[k]}
              percentage={pct[k]}
              testId={`sentiment-strip-${k}`}
              link={href && linkInfo ? { href, ...linkInfo } : undefined}
            />
          </div>
        );
      })}
    </Card>
  );
}

/**
 * Today's board sentiment from `url`. Refetches (debounced) whenever
 * `refreshKey` changes, e.g. on an `agent.sentiment` WebSocket message, and
 * every few minutes so the strip rolls over at the business-day boundary.
 */
export function useBoardSentiment(url: string, refreshKey: unknown): BoardSentiment | null {
  const [totals, setTotals] = useState<BoardSentiment | null>(null);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    const t = setInterval(() => setTick((n) => n + 1), 5 * 60_000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    let cancelled = false;
    const t = setTimeout(() => {
      fetch(url, { credentials: "include" })
        .then((res) => (res.ok ? res.json() : null))
        .then((data) => {
          if (cancelled || !data) return;
          setTotals({
            positive: data.positive || 0,
            neutral: data.neutral || 0,
            negative: data.negative || 0,
            byUser: data.byUser && typeof data.byUser === "object" ? data.byUser : {},
            negativeByTeam: data.negativeByTeam && typeof data.negativeByTeam === "object" ? data.negativeByTeam : {},
          });
        })
        .catch(() => {});
    }, refreshKey ? 300 : 0);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [url, refreshKey, tick]);

  return totals;
}
