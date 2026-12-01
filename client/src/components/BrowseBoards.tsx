import { useMemo, useState } from "react";
import { Link } from "wouter";
import { ExternalLink, Loader2, Search, Star } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useToast } from "@/hooks/use-toast";
import { useAllBoards, useMyBoards } from "@/hooks/use-my-boards";
import type { BoardInfo } from "@shared/boards";

const KIND_LABEL: Record<BoardInfo["kind"], string> = {
  customer: "Dashboard",
  teams: "All teams",
  team: "Team",
  group: "Group",
};

// Searchable, company-grouped directory of every active board. Each row opens
// the board or adds/removes it from the signed-in user's My boards.
export function BrowseBoards() {
  const { data: options = [], isLoading, isError } = useAllBoards();
  const { has, add, remove } = useMyBoards();
  const { toast } = useToast();
  const [search, setSearch] = useState("");
  const [pendingKey, setPendingKey] = useState<string | null>(null);

  const groups = useMemo(() => {
    const q = search.trim().toLowerCase();
    const out: { customerId: string; customerName: string; boards: BoardInfo[] }[] = [];
    for (const b of options) {
      if (q && !b.name.toLowerCase().includes(q) && !b.customerName.toLowerCase().includes(q)) continue;
      let g = out.find((x) => x.customerId === b.customerId);
      if (!g) {
        g = { customerId: b.customerId, customerName: b.customerName, boards: [] };
        out.push(g);
      }
      g.boards.push(b);
    }
    return out;
  }, [options, search]);

  const toggle = (board: BoardInfo) => {
    const pinned = has(board.key);
    const mutation = pinned ? remove : add;
    setPendingKey(board.key);
    mutation.mutate(board.key, {
      onSuccess: () =>
        toast({ title: pinned ? `Removed ${board.name} from My boards` : `Added ${board.name} to My boards` }),
      onError: (err: any) => toast({ title: err?.message || "Failed to update My boards", variant: "destructive" }),
      onSettled: () => setPendingKey(null),
    });
  };

  return (
    <div className="flex flex-col gap-3" data-testid="browse-boards">
      <div className="relative">
        <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
        <Input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search boards or companies…"
          className="pl-9"
          data-testid="input-browse-boards-search"
        />
      </div>
      {isLoading ? (
        <div className="flex justify-center py-8">
          <Loader2 className="w-5 h-5 animate-spin text-muted-foreground" />
        </div>
      ) : isError ? (
        <p className="text-sm text-destructive py-4" data-testid="text-browse-boards-error">
          Couldn't load the board list. Please refresh the page.
        </p>
      ) : groups.length === 0 ? (
        <p className="text-sm text-muted-foreground py-4" data-testid="text-browse-boards-none">
          {options.length === 0 ? "No boards available yet." : "No boards match your search."}
        </p>
      ) : (
        <div className="flex flex-col gap-4">
          {groups.map((g) => (
            <div key={g.customerId} data-testid={`browse-group-${g.customerId}`}>
              <div className="px-1 pb-1.5 text-xs font-medium uppercase tracking-wider text-muted-foreground">
                {g.customerName}
              </div>
              <div className="rounded-md border divide-y">
                {g.boards.map((b) => {
                  const pinned = has(b.key);
                  return (
                    <div key={b.key} className="flex items-center gap-2 px-3 py-2" data-testid={`browse-row-${b.key}`}>
                      <Button
                        size="icon"
                        variant="ghost"
                        onClick={() => toggle(b)}
                        disabled={pendingKey === b.key}
                        title={pinned ? "Remove from my boards" : "Add to my boards"}
                        aria-pressed={pinned}
                        data-testid={`button-browse-toggle-${b.key}`}
                      >
                        <Star className={`w-4 h-4 ${pinned ? "fill-amber-400 text-amber-400" : ""}`} />
                      </Button>
                      <span className="text-sm flex-1 min-w-0 truncate">{b.name}</span>
                      <span className="text-[11px] uppercase tracking-wider text-muted-foreground w-20 text-right">
                        {KIND_LABEL[b.kind]}
                      </span>
                      <Link href={b.url}>
                        <Button size="sm" variant="ghost" className="gap-1.5" data-testid={`link-browse-open-${b.key}`}>
                          <ExternalLink className="w-3.5 h-3.5" />
                          Open
                        </Button>
                      </Link>
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
