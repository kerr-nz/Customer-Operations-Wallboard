import { Link } from "wouter";
import { useState, useEffect } from "react";
import { Wifi, WifiOff, Sun, Moon, Home, Settings, LogOut } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { CompanyLogo } from "@/components/CompanyLogo";
import { PinBoardToggle } from "@/components/MyBoardsControls";
import { useCompanyName } from "@/hooks/useCompanyName";
import { useAuth } from "@/hooks/use-auth";
import { MY_BOARDS_PATH } from "@shared/boards";

function ThemeToggle() {
  const [dark, setDark] = useState(true);

  useEffect(() => {
    const saved = localStorage.getItem("spoke-theme");
    if (saved === "light") {
      setDark(false);
      document.documentElement.classList.remove("dark");
    } else {
      setDark(true);
      document.documentElement.classList.add("dark");
    }
  }, []);

  const toggle = () => {
    const next = !dark;
    setDark(next);
    if (next) {
      document.documentElement.classList.add("dark");
      localStorage.setItem("spoke-theme", "dark");
    } else {
      document.documentElement.classList.remove("dark");
      localStorage.setItem("spoke-theme", "light");
    }
  };

  return (
    <Button size="icon" variant="ghost" onClick={toggle} title="Toggle day/night" data-testid="button-theme-toggle">
      {dark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
    </Button>
  );
}

function LiveClock() {
  const [time, setTime] = useState(new Date());

  useEffect(() => {
    const interval = setInterval(() => setTime(new Date()), 1000);
    return () => clearInterval(interval);
  }, []);

  return (
    <span className="text-sm tabular-nums text-muted-foreground font-mono" data-testid="text-live-clock">
      {time.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" })}
    </span>
  );
}

interface AppTopBarProps {
  title: string;
  subtitle: string;
  titleTestId?: string;
  // Live-feed connection state. Leave undefined on pages without a live feed
  // (My boards, reports, admin) to hide the Connected badge.
  connected?: boolean;
  // "My boards" key of the board being viewed; shows the pin star for
  // signed-in users. Omit on pages that can't be pinned.
  boardKey?: string;
}

// The one top bar used on every page. Navigation is always: My boards (the
// centered button, or the logo) → pick a tile. Only the pin star varies by page.
export function AppTopBar({ title, subtitle, titleTestId = "text-page-title", connected, boardKey }: AppTopBarProps) {
  const { logoUrl } = useCompanyName();
  const { isAdmin } = useAuth();

  return (
    <header
      className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 border-b lg:grid lg:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] lg:gap-4"
      data-testid="app-top-bar"
    >
      <Link
        href={MY_BOARDS_PATH}
        className="flex items-center gap-2 min-w-0 rounded-md px-1 -mx-1 py-1 -my-1 cursor-pointer hover-elevate focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring lg:justify-self-start"
        title="Go to My boards"
        aria-label={`${title} — go to My boards`}
        data-testid="link-logo-home"
      >
        <CompanyLogo logoUrl={logoUrl} size={32} />
        <div className="min-w-0">
          <h1 className="text-sm font-semibold leading-none truncate" data-testid={titleTestId}>{title}</h1>
          <p className="text-xs text-muted-foreground leading-none mt-0.5 truncate">{subtitle}</p>
        </div>
      </Link>

      <div className="order-last w-full flex justify-center lg:order-none lg:w-auto">
        <Link href={MY_BOARDS_PATH}>
          <Button
            variant="outline"
            size="lg"
            className="gap-2 border-2 text-base font-semibold"
            title="Home — My boards"
            data-testid="button-home"
          >
            <Home className="w-5 h-5" />
            My boards
          </Button>
        </Link>
      </div>

      <div className="flex flex-wrap items-center justify-end gap-3 lg:justify-self-end">
        {boardKey && <PinBoardToggle boardKey={boardKey} />}
        <LiveClock />
        {connected !== undefined && (
          <Badge
            variant={connected ? "secondary" : "destructive"}
            className="gap-1.5"
            data-testid="badge-connection-status"
          >
            {connected ? <Wifi className="w-3 h-3" /> : <WifiOff className="w-3 h-3" />}
            {connected ? "Connected" : "Disconnected"}
          </Badge>
        )}
        <ThemeToggle />
        {isAdmin && (
          <Link href="/admin">
            <Button size="icon" variant="ghost" title="Admin" data-testid="button-admin-link">
              <Settings className="w-4 h-4" />
            </Button>
          </Link>
        )}
        <a href="/api/auth/logout">
          <Button size="icon" variant="ghost" title="Log out" data-testid="button-logout">
            <LogOut className="w-4 h-4" />
          </Button>
        </a>
      </div>
    </header>
  );
}
