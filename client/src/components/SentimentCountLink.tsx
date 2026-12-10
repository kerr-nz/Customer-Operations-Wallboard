import { buildEnlightenExploreUrl, type EnlightenSentiment, type EnlightenTimeRange } from "@shared/enlighten";
import { SENTIMENT_STYLES } from "@/components/SentimentPanel";

interface SentimentCountLinkProps {
  sentiment: EnlightenSentiment;
  count: number;
  /** Enlighten base address; when null/empty the count is plain text. */
  enlightenUrl?: string | null;
  /** The user's email; when unknown the count is plain text. */
  email?: string | null;
  timeRange?: EnlightenTimeRange;
  /** Show the sentiment icon before the number. */
  showIcon?: boolean;
  testId?: string;
}

/**
 * One user's positive or negative call count. Opens those calls in Enlighten
 * (filtered to the user's email, the time range and the sentiment) in a new
 * tab when the Enlighten address and the user's email are known. Zero counts
 * render muted.
 */
export function SentimentCountLink({ sentiment, count, enlightenUrl, email, timeRange, showIcon, testId }: SentimentCountLinkProps) {
  const style = SENTIMENT_STYLES[sentiment];
  const href = enlightenUrl && email ? buildEnlightenExploreUrl(enlightenUrl, sentiment, { userEmail: email, timeRange }) : null;
  const tone = count ? `font-medium ${style.color}` : "text-muted-foreground";
  const content = (
    <>
      {showIcon && <span className="[&>svg]:w-3 [&>svg]:h-3">{style.icon}</span>}
      <span className="tabular-nums">{count}</span>
    </>
  );

  if (!href) {
    return (
      <span className={`inline-flex items-center gap-1 ${tone}`} data-testid={testId}>
        {content}
      </span>
    );
  }
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      title={`Open ${style.label.toLowerCase()} calls in Enlighten`}
      onClick={(e) => e.stopPropagation()}
      className={`inline-flex items-center gap-1 rounded-sm underline decoration-dotted underline-offset-2 hover:decoration-solid focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring ${tone} ${count ? "" : "opacity-60"}`}
      data-testid={testId}
    >
      {content}
    </a>
  );
}
