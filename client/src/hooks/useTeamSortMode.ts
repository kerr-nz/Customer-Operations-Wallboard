import { useCallback, useEffect, useState } from "react";
import { DEFAULT_TEAM_SORT_MODE, TEAM_SORT_MODES, type TeamSortMode } from "@/lib/teamStats";

// The team-row sort mode is a per-browser preference shared by every board.
// It lives in a persistent cookie (one year, renewed on every change) — not a
// session cookie — so it survives closing the browser. Clearing cookies
// resets it to Priority.
export const TEAM_SORT_COOKIE = "spoke_team_sort";
const ONE_YEAR_SECONDS = 365 * 24 * 60 * 60;

function readCookie(): TeamSortMode {
  if (typeof document === "undefined") return DEFAULT_TEAM_SORT_MODE;
  const match = document.cookie.split("; ").find((c) => c.startsWith(`${TEAM_SORT_COOKIE}=`));
  const value = match ? decodeURIComponent(match.slice(TEAM_SORT_COOKIE.length + 1)) : "";
  return (TEAM_SORT_MODES as string[]).includes(value) ? (value as TeamSortMode) : DEFAULT_TEAM_SORT_MODE;
}

function writeCookie(mode: TeamSortMode) {
  const expires = new Date(Date.now() + ONE_YEAR_SECONDS * 1000).toUTCString();
  const secure = window.location.protocol === "https:" ? "; Secure" : "";
  document.cookie = `${TEAM_SORT_COOKIE}=${encodeURIComponent(mode)}; path=/; max-age=${ONE_YEAR_SECONDS}; expires=${expires}; SameSite=Lax${secure}`;
}

// Keeps every mounted board in this tab in step when the mode changes.
const listeners = new Set<(m: TeamSortMode) => void>();

export function useTeamSortMode(): [TeamSortMode, (m: TeamSortMode) => void] {
  const [mode, setModeState] = useState<TeamSortMode>(readCookie);

  useEffect(() => {
    listeners.add(setModeState);
    // Another tab may have changed it while this board was open.
    const onFocus = () => setModeState(readCookie());
    window.addEventListener("focus", onFocus);
    return () => {
      listeners.delete(setModeState);
      window.removeEventListener("focus", onFocus);
    };
  }, []);

  const setMode = useCallback((m: TeamSortMode) => {
    writeCookie(m);
    listeners.forEach((l) => l(m));
  }, []);

  return [mode, setMode];
}
