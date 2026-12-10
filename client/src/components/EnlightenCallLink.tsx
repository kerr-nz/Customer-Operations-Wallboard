import { ExternalLink } from "lucide-react";
import type { CallData } from "@shared/schema";
import { enlightenCallHref, isCallLive } from "@shared/enlighten";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

export { isCallLive };

interface EnlightenCallLinkProps {
  call: CallData;
  /** Enlighten base address; when null/empty no button is rendered. */
  enlightenUrl?: string | null;
}

/**
 * Small icon button that opens a finished call in Enlighten's call viewer in a
 * new tab. Renders nothing for live/ringing calls, calls without an ID or
 * without a sentiment, or when the Enlighten setting is cleared.
 */
export function EnlightenCallLink({ call, enlightenUrl }: EnlightenCallLinkProps) {
  const href = enlightenCallHref(enlightenUrl, call);
  if (!href) return null;

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <a
          href={href}
          target="_blank"
          rel="noopener noreferrer"
          aria-label="Open in Enlighten"
          onClick={(e) => e.stopPropagation()}
          className="inline-flex items-center justify-center h-6 w-6 flex-shrink-0 rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
          data-testid={`link-enlighten-call-${call.id}`}
        >
          <ExternalLink className="w-3.5 h-3.5" />
        </a>
      </TooltipTrigger>
      <TooltipContent side="left">Open in Enlighten</TooltipContent>
    </Tooltip>
  );
}
