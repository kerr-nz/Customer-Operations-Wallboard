import { useEffect } from "react";
import { Link } from "wouter";
import { Building2, Globe, LayoutGrid, Loader2, Settings, Users, UsersRound, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { CompanyLogo } from "@/components/CompanyLogo";
import { useCompanyName } from "@/hooks/useCompanyName";
import { useAuth } from "@/hooks/use-auth";
import { useMyBoards } from "@/hooks/use-my-boards";
import { useToast } from "@/hooks/use-toast";
import type { BoardInfo } from "@shared/boards";

const KIND_LABEL: Record<BoardInfo["kind"], string> = {
  customer: "Company dashboard",
  team: "Team wallboard",
  group: "Group wallboard",
};

function KindIcon({ kind }: { kind: BoardInfo["kind"] }) {
  const cls = "w-6 h-6 text-primary";
  if (kind === "customer") return <Building2 className={cls} />;
  if (kind === "group") return <UsersRound className={cls} />;
  return <Users className={cls} />;
}

export default function MyBoardsPage() {
  const { companyName, logoUrl } = useCompanyName();
  const { isAdmin } = useAuth();
  const { boards, isLoading, isError, remove } = useMyBoards();
  const { toast } = useToast();

  useEffect(() => {
    document.title = `${companyName} - My boards`;
  }, [companyName]);

  const handleRemove = (board: BoardInfo) => {
    remove.mutate(board.key, {
      onSuccess: () => toast({ title: `Removed ${board.name} from My boards` }),
      onError: (err: any) => toast({ title: err?.message || "Failed to remove", variant: "destructive" }),
    });
  };

  return (
    <div className="flex flex-col min-h-screen bg-background">
      <header className="flex items-center justify-between gap-4 px-4 py-3 border-b flex-wrap">
        <div className="flex items-center gap-2">
          <CompanyLogo logoUrl={logoUrl} size={32} />
          <div>
            <h1 className="text-sm font-semibold leading-none" data-testid="text-my-boards-title">My boards</h1>
            <p className="text-xs text-muted-foreground leading-none mt-0.5">{companyName}</p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Link href="/spoke">
            <Button size="sm" variant="ghost" className="gap-1.5" data-testid="link-global-wallboard">
              <Globe className="w-4 h-4" />
              Company wallboard
            </Button>
          </Link>
          {isAdmin && (
            <Link href="/admin">
              <Button size="icon" variant="ghost" data-testid="button-admin-link">
                <Settings className="w-4 h-4" />
              </Button>
            </Link>
          )}
        </div>
      </header>

      <main className="flex-1 p-6">
        {isLoading ? (
          <div className="flex justify-center py-16">
            <Loader2 className="w-6 h-6 animate-spin text-muted-foreground" />
          </div>
        ) : isError ? (
          <p className="text-center text-sm text-destructive py-16" data-testid="text-my-boards-error">
            Couldn't load your boards. Please refresh the page.
          </p>
        ) : boards.length === 0 ? (
          <Card className="max-w-md mx-auto p-8 text-center flex flex-col items-center gap-3" data-testid="text-my-boards-empty">
            <LayoutGrid className="w-10 h-10 text-muted-foreground opacity-50" />
            <h2 className="font-semibold">No boards yet</h2>
            <p className="text-sm text-muted-foreground">
              Open any team or group wallboard and click <strong>★ Add to my boards</strong> to see it here.
              Your boards open automatically when you sign in.
            </p>
            <Link href="/spoke">
              <Button variant="outline" className="mt-2" data-testid="button-open-global">Open company wallboard</Button>
            </Link>
          </Card>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4 max-w-6xl mx-auto" data-testid="grid-my-boards">
            {boards.map((board) => (
              <div key={board.key} className="relative group">
                <Link href={board.url}>
                  <Card
                    className="p-6 min-h-[140px] flex flex-col justify-between gap-4 cursor-pointer hover-elevate active-elevate-2"
                    data-testid={`tile-board-${board.key}`}
                  >
                    <div className="flex items-start gap-3 pr-8">
                      <div className="w-11 h-11 rounded-md bg-primary/10 flex items-center justify-center shrink-0">
                        <KindIcon kind={board.kind} />
                      </div>
                      <div className="min-w-0">
                        <div className="text-lg font-semibold leading-tight break-words">{board.name}</div>
                        <div className="text-sm text-muted-foreground mt-1 truncate">{board.customerName}</div>
                      </div>
                    </div>
                    <div className="text-xs uppercase tracking-wider text-muted-foreground">{KIND_LABEL[board.kind]}</div>
                  </Card>
                </Link>
                <div className="absolute top-2 right-2">
                  <Button
                    size="icon"
                    variant="ghost"
                    title="Remove from my boards"
                    onClick={() => handleRemove(board)}
                    disabled={remove.isPending}
                    data-testid={`button-remove-board-${board.key}`}
                  >
                    <X className="w-4 h-4" />
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}
      </main>
    </div>
  );
}
