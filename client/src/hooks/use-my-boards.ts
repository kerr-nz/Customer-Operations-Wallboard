import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { BoardInfo, MyBoardsResponse } from "@shared/boards";
import { useAuth } from "@/hooks/use-auth";

export const MY_BOARDS_QUERY_KEY = ["/api/me/boards"] as const;

async function fetchMyBoards(): Promise<MyBoardsResponse> {
  const res = await fetch("/api/me/boards", { credentials: "include" });
  if (!res.ok) throw new Error(`${res.status}: ${res.statusText}`);
  return res.json();
}

async function changeBoard(method: "POST" | "DELETE", key: string): Promise<MyBoardsResponse> {
  const url = method === "DELETE" ? `/api/me/boards?board=${encodeURIComponent(key)}` : "/api/me/boards";
  const res = await fetch(url, {
    method,
    headers: method === "POST" ? { "Content-Type": "application/json" } : {},
    body: method === "POST" ? JSON.stringify({ board: key }) : undefined,
    credentials: "include",
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data?.error || data?.message || "Failed to update My boards");
  return data;
}

// The signed-in user's "My boards" list (server-side, follows them across
// devices). Disabled for anonymous / IP-allowlisted viewers.
export function useMyBoards() {
  const { isAuthenticated } = useAuth();
  const queryClient = useQueryClient();

  const query = useQuery<MyBoardsResponse>({
    queryKey: MY_BOARDS_QUERY_KEY,
    queryFn: fetchMyBoards,
    enabled: isAuthenticated,
    staleTime: 30_000,
    retry: false,
  });

  const onSuccess = (data: MyBoardsResponse) => {
    queryClient.setQueryData(MY_BOARDS_QUERY_KEY, data);
  };
  const add = useMutation({ mutationFn: (key: string) => changeBoard("POST", key), onSuccess });
  const remove = useMutation({ mutationFn: (key: string) => changeBoard("DELETE", key), onSuccess });

  return {
    isAuthenticated,
    boards: query.data?.boards ?? [],
    isLoading: query.isLoading,
    isError: query.isError,
    has: (key: string) => (query.data?.boards ?? []).some((b) => b.key === key),
    add,
    remove,
  };
}

export const ALL_BOARDS_QUERY_KEY = ["/api/boards"] as const;

// Directory of every active board (company dashboards, team wallboards and
// group sub-wallboards) for signed-in users to browse and pin.
export function useAllBoards(enabled = true) {
  const { isAuthenticated } = useAuth();
  return useQuery<BoardInfo[]>({
    queryKey: ALL_BOARDS_QUERY_KEY,
    queryFn: async () => {
      const res = await fetch("/api/boards", { credentials: "include" });
      if (!res.ok) throw new Error(`${res.status}: ${res.statusText}`);
      return res.json();
    },
    enabled: isAuthenticated && enabled,
    staleTime: 60_000,
    retry: false,
  });
}
