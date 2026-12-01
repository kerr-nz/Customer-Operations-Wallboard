import { Star } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import { useMyBoards } from "@/hooks/use-my-boards";

// "★ Add to my boards" / "Remove from my boards" toggle for the board being
// viewed. Persists server-side. Hidden for anonymous viewers.
export function PinBoardToggle({ boardKey }: { boardKey: string }) {
  const { isAuthenticated, isLoading, has, add, remove } = useMyBoards();
  const { toast } = useToast();
  if (!isAuthenticated || isLoading) return null;

  const pinned = has(boardKey);
  const pending = add.isPending || remove.isPending;

  const onClick = () => {
    const mutation = pinned ? remove : add;
    mutation.mutate(boardKey, {
      onSuccess: () => toast({ title: pinned ? "Removed from My boards" : "Added to My boards" }),
      onError: (err: any) =>
        toast({ title: err?.message || "Failed to update My boards", variant: "destructive" }),
    });
  };

  return (
    <Button
      size="sm"
      variant={pinned ? "secondary" : "ghost"}
      className="gap-1.5"
      onClick={onClick}
      disabled={pending}
      title={pinned ? "Remove from my boards" : "Add to my boards"}
      data-testid="button-toggle-my-board"
    >
      <Star className={`w-4 h-4 ${pinned ? "fill-amber-400 text-amber-400" : ""}`} />
      <span className="hidden md:inline">{pinned ? "Remove from my boards" : "Add to my boards"}</span>
    </Button>
  );
}
