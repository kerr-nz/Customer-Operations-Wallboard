import { useEffect, useState } from "react";
import { Card } from "@/components/ui/card";
import { SENTIMENT_STYLES, SentimentRow, sentimentPercentages } from "@/components/SentimentPanel";

export interface SentimentTotals {
  positive: number;
  neutral: number;
  negative: number;
}

/**
 * Full-width sentiment strip for team and group wallboards: the company
 * Sentiment panel's three rows laid out side by side (stacked on narrow
 * screens). Counts are today's calls handled by the users on the board.
 */
export function SentimentStrip({ totals }: { totals: SentimentTotals | null }) {
  const c = totals || { positive: 0, neutral: 0, negative: 0 };
  const pct = sentimentPercentages(c);
  const keys = ["positive", "neutral", "negative"] as const;
  return (
    <Card
      className="p-4 grid grid-cols-1 md:grid-cols-3 gap-4 md:gap-0 md:divide-x divide-border"
      data-testid="sentiment-strip"
      title="Sentiment on today's calls handled by the people on this board"
    >
      {keys.map((k, i) => (
        <div key={k} className={i === 0 ? "md:pr-4" : i === 1 ? "md:px-4" : "md:pl-4"}>
          <SentimentRow {...SENTIMENT_STYLES[k]} count={c[k]} percentage={pct[k]} testId={`sentiment-strip-${k}`} />
        </div>
      ))}
    </Card>
  );
}

/**
 * Today's board sentiment from `url`. Refetches (debounced) whenever
 * `refreshKey` changes, e.g. on an `agent.sentiment` WebSocket message, and
 * every few minutes so the strip rolls over at the business-day boundary.
 */
export function useBoardSentiment(url: string, refreshKey: unknown): SentimentTotals | null {
  const [totals, setTotals] = useState<SentimentTotals | null>(null);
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
          setTotals({ positive: data.positive || 0, neutral: data.neutral || 0, negative: data.negative || 0 });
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
