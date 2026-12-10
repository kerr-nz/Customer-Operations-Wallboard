import { Switch, Route, Redirect, useLocation } from "wouter";
import { queryClient } from "./lib/queryClient";
import { QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import NotFound from "@/pages/not-found";
import Dashboard from "@/pages/Dashboard";
import Admin from "@/pages/Admin";
import TeamWallboard from "@/pages/TeamWallboard";
import GroupWallboard from "@/pages/GroupWallboard";
import TeamBoard from "@/pages/TeamBoard";
import AgentReport from "@/pages/AgentReport";
import LoginPage from "@/pages/LoginPage";
import ResetPasswordPage from "@/pages/ResetPasswordPage";
import MyBoardsPage from "@/pages/MyBoardsPage";
import { useAuth } from "@/hooks/use-auth";
import { useWallboardAccess } from "@/hooks/use-wallboard-access";
import { MY_BOARDS_PATH } from "@shared/boards";
import { ShieldAlert } from "lucide-react";
import { Button } from "@/components/ui/button";

function CustomerDashboard({ params }: { params: { customerId: string } }) {
  return <Dashboard customerId={params.customerId} />;
}

function CustomerTeamWallboard({ params }: { params: { customerId: string; teamId: string } }) {
  return <TeamWallboard customerId={params.customerId} teamId={params.teamId} />;
}

function CustomerGroupWallboard({ params }: { params: { customerId: string; groupSlug: string } }) {
  return <GroupWallboard customerId={params.customerId} groupSlug={params.groupSlug} />;
}

function CustomerTeamBoard({ params }: { params: { customerId: string } }) {
  return <TeamBoard customerId={params.customerId} />;
}

function AuthLoading() {
  return (
    <div className="flex items-center justify-center h-screen bg-background">
      <div className="text-muted-foreground">Loading...</div>
    </div>
  );
}

// Admin-only. Unauthenticated users see the login page; logged-in non-admins
// get an explicit "Administrators only" message rather than a silent redirect.
function RequireAdmin({ children }: { children: React.ReactNode }) {
  const { isLoading, isAuthenticated, isAdmin } = useAuth();

  if (isLoading) return <AuthLoading />;
  if (!isAuthenticated) return <LoginPage />;
  if (!isAdmin) return <AdminOnlyMessage />;
  return <>{children}</>;
}

// Renders the wallboard when the visitor may view it (authenticated OR their IP
// is allowlisted), otherwise shows the login page. `probePath` points at the
// backend access probe for the specific wallboard being viewed.
function RequireWallboardView({
  probePath,
  children,
}: {
  probePath: string;
  children: React.ReactNode;
}) {
  const { canView, isLoading } = useWallboardAccess(probePath);

  if (isLoading) return <AuthLoading />;
  if (!canView) return <LoginPage />;
  return <>{children}</>;
}

// Always requires a logged-in user, even on IP-allowlisted networks
// (used by the agent performance reports).
function RequireLogin({ children }: { children: React.ReactNode }) {
  const { isLoading, isAuthenticated } = useAuth();
  if (isLoading) return <AuthLoading />;
  if (!isAuthenticated) return <LoginPage />;
  return <>{children}</>;
}

function AdminOnlyMessage() {
  const [, setLocation] = useLocation();
  return (
    <div className="flex items-center justify-center h-screen bg-background p-6">
      <div
        className="flex flex-col items-center gap-3 text-center max-w-md"
        data-testid="message-admin-only"
      >
        <ShieldAlert className="w-10 h-10 text-destructive" />
        <h1 className="text-lg font-semibold">Administrators only</h1>
        <p className="text-sm text-muted-foreground">
          This page is restricted to administrators. Your account does not have
          admin access. Please contact an administrator if you need access.
        </p>
        <Button
          className="mt-2"
          onClick={() => setLocation(MY_BOARDS_PATH)}
          data-testid="button-return-home"
        >
          Return Home
        </Button>
      </div>
    </div>
  );
}

function ProtectedAdmin() {
  return (
    <RequireAdmin>
      <Admin />
    </RequireAdmin>
  );
}

// Home (/). Signed-in users go to My boards; everyone else sees the login
// page, which reloads / after sign-in and so lands on My boards too.
// Anonymous allowlisted viewers must open a specific board URL.
function HomeRoute() {
  const { isLoading, isAuthenticated } = useAuth();
  if (isLoading) return <AuthLoading />;
  if (!isAuthenticated) return <LoginPage />;
  return <Redirect to={MY_BOARDS_PATH} replace />;
}

function ProtectedMyBoards() {
  return (
    <RequireLogin>
      <MyBoardsPage />
    </RequireLogin>
  );
}

function Router() {
  return (
    <>
      <Switch>
        <Route path="/admin" component={ProtectedAdmin} />
        <Route path="/reset-password">
          <ResetPasswordPage />
        </Route>
        <Route path="/welcome-invite">
          <ResetPasswordPage mode="invite" />
        </Route>
        {/* Legacy global-wallboard URL; follows the same rules as Home. */}
        <Route path="/spoke">
          <Redirect to="/" replace />
        </Route>
        <Route path="/my-boards" component={ProtectedMyBoards} />
        <Route path="/:customerId/teams">
          {(params) => (
            <RequireWallboardView probePath={`/api/access/customer/${(params as { customerId: string }).customerId}`}>
              <CustomerTeamBoard params={params as { customerId: string }} />
            </RequireWallboardView>
          )}
        </Route>
        <Route path="/:customerId/team/:teamId/agents/*?">
          {(params) => (
            <RequireLogin>
              <AgentReport
                customerId={(params as { customerId: string }).customerId}
                scope={{ kind: "team", teamId: (params as { teamId: string }).teamId }}
                subpath={(params as Record<string, string | undefined>)["*"] || ""}
              />
            </RequireLogin>
          )}
        </Route>
        <Route path="/:customerId/team/:teamId">
          {(params) => (
            <RequireWallboardView probePath={`/api/access/customer/${(params as { customerId: string; teamId: string }).customerId}`}>
              <CustomerTeamWallboard params={params as { customerId: string; teamId: string }} />
            </RequireWallboardView>
          )}
        </Route>
        <Route path="/:customerId/group/:groupSlug/agents/*?">
          {(params) => (
            <RequireLogin>
              <AgentReport
                customerId={(params as { customerId: string }).customerId}
                scope={{ kind: "group", groupSlug: (params as { groupSlug: string }).groupSlug }}
                subpath={(params as Record<string, string | undefined>)["*"] || ""}
              />
            </RequireLogin>
          )}
        </Route>
        <Route path="/:customerId/group/:groupSlug">
          {(params) => (
            <RequireWallboardView probePath={`/api/access/customer/${(params as { customerId: string; groupSlug: string }).customerId}`}>
              <CustomerGroupWallboard params={params as { customerId: string; groupSlug: string }} />
            </RequireWallboardView>
          )}
        </Route>
        <Route path="/:customerId">
          {(params) => (
            <RequireWallboardView probePath={`/api/access/customer/${(params as { customerId: string }).customerId}`}>
              <CustomerDashboard params={params as { customerId: string }} />
            </RequireWallboardView>
          )}
        </Route>
        <Route path="/" component={HomeRoute} />
        <Route component={NotFound} />
      </Switch>
    </>
  );
}

function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <Toaster />
        <Router />
      </TooltipProvider>
    </QueryClientProvider>
  );
}

export default App;
