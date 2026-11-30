import { useEffect, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { BarChart3, ChevronDown, ChevronUp, History, Loader2, Tags } from "lucide-react";
import { Label } from "@/components/ui/label";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import type { CatalogueEntry } from "@/components/agentReport/types";

function fmtSeen(iso: string) {
  return new Date(iso).toLocaleDateString([], { day: "numeric", month: "short", year: "numeric" });
}

const invalidateReports = () =>
  queryClient.invalidateQueries({
    predicate: (q) => String(q.queryKey[0]).includes("/agent-report/") || String(q.queryKey[0]).includes("/agent-reasons") || String(q.queryKey[0]).includes("/agent-analytics/"),
  });

// One status reason list per company, managed on the Admin page.
export function StatusReasonsManagement({ customerId }: { customerId: string }) {
  const { toast } = useToast();
  const [expanded, setExpanded] = useState(false);
  const { data, isLoading } = useQuery<{ reasons: CatalogueEntry[] }>({
    queryKey: [`/api/admin/customers/${customerId}/agent-reasons`],
    enabled: expanded,
    staleTime: 0,
  });

  const update = useMutation({
    mutationFn: (body: { status: string; code: string; displayLabel?: string | null; source?: "system" | "agent"; hidden?: boolean }) =>
      apiRequest("PATCH", `/api/admin/customers/${customerId}/agent-reasons`, body),
    onSuccess: invalidateReports,
    onError: (e: Error) => toast({ title: "Couldn't save", description: e.message, variant: "destructive" }),
  });

  const newCount = data?.reasons.filter((r) => r.isNew).length || 0;

  return (
    <div className="mt-3 border-t pt-3">
      <button
        onClick={() => setExpanded(!expanded)}
        className="flex items-center gap-2 text-xs text-muted-foreground hover-elevate rounded-md px-2 py-1 w-full text-left"
        data-testid={`button-reasons-toggle-${customerId}`}
      >
        <Tags className="w-3.5 h-3.5" />
        <span className="font-medium">Status reasons</span>
        {data && (
          <Badge variant="secondary" className="text-[10px] px-1.5 py-0">{data.reasons.length}</Badge>
        )}
        {newCount > 0 && <Badge className="text-[9px] px-1 py-0 bg-emerald-500/15 text-emerald-400 border-0">{newCount} new</Badge>}
        {expanded ? <ChevronUp className="w-3.5 h-3.5 ml-auto" /> : <ChevronDown className="w-3.5 h-3.5 ml-auto" />}
      </button>

      {expanded && (
        <div className="mt-2 flex flex-col gap-2">
          <p className="text-xs text-muted-foreground px-2">
            One list for this company, used by every agent performance report. Reasons are added automatically the first time an agent's status arrives with one.
          </p>
          {isLoading || !data ? (
            <div className="flex justify-center py-4"><Loader2 className="w-4 h-4 animate-spin text-muted-foreground" /></div>
          ) : data.reasons.length === 0 ? (
            <p className="text-xs text-muted-foreground px-2 py-1">No reasons seen yet.</p>
          ) : (
            <div className="overflow-x-auto rounded-md border">
              <table className="w-full text-sm" data-testid={`table-reason-catalogue-${customerId}`}>
                <thead className="border-b bg-muted/30">
                  <tr className="text-[11px] uppercase tracking-wider text-muted-foreground">
                    <th className="px-3 py-2 text-left font-medium">Status</th>
                    <th className="px-3 py-2 text-left font-medium">Code</th>
                    <th className="px-3 py-2 text-left font-medium">Name in phone system</th>
                    <th className="px-3 py-2 text-left font-medium">Show in reports as</th>
                    <th className="px-3 py-2 text-left font-medium">Set by</th>
                    <th className="px-3 py-2 text-left font-medium">First seen</th>
                    <th className="px-3 py-2 text-left font-medium">Last seen</th>
                    <th className="px-3 py-2 text-left font-medium">Hidden</th>
                  </tr>
                </thead>
                <tbody>
                  {data.reasons.map((r) => (
                    <CatalogueRow key={`${r.status}:${r.code}`} r={r} onSave={(patch) => update.mutate({ status: r.status, code: r.code, ...patch })} />
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// Global setting (all companies): the rapid toggle window.
export function AgentReportSettings() {
  const { toast } = useToast();
  const { data } = useQuery<{ rapidToggleSeconds: number }>({ queryKey: ["/api/admin/agent-analytics/settings"] });
  const [rapid, setRapid] = useState("");
  useEffect(() => {
    if (data) setRapid(String(data.rapidToggleSeconds));
  }, [data?.rapidToggleSeconds]);

  const save = useMutation({
    mutationFn: (n: number) => apiRequest("PATCH", "/api/admin/agent-analytics/settings", { rapidToggleSeconds: n }),
    onSuccess: () => {
      invalidateReports();
      toast({ title: "Rapid toggle window saved" });
    },
    onError: (e: Error) => toast({ title: "Couldn't save", description: e.message, variant: "destructive" }),
  });

  return (
    <div>
      <div className="flex items-center justify-between gap-4 mb-4">
        <div className="flex items-center gap-2">
          <BarChart3 className="w-5 h-5 text-muted-foreground" />
          <h2 className="text-lg font-semibold">Agent Performance Settings</h2>
        </div>
      </div>
      <Card className="p-4 flex flex-col gap-1.5">
        <Label htmlFor="rapid-seconds" className="text-sm">Rapid toggle window</Label>
        <p className="text-xs text-muted-foreground">
          Counts an agent going from Available to an Offline or Busy state and back to Available within this many seconds (5–600). Only changes set by the Agent count. Applies to all customers.
        </p>
        <div className="flex items-center gap-2">
          <Input
            id="rapid-seconds"
            type="number"
            min={5}
            max={600}
            className="h-9 w-28"
            value={rapid}
            onChange={(e) => setRapid(e.target.value)}
            data-testid="input-rapid-seconds"
          />
          <span className="text-xs text-muted-foreground">seconds</span>
          <Button
            size="sm"
            disabled={!data || save.isPending || rapid === String(data.rapidToggleSeconds)}
            onClick={() => save.mutate(Number(rapid))}
            data-testid="button-save-rapid"
          >
            Save
          </Button>
        </div>
      </Card>
    </div>
  );
}

function CatalogueRow({ r, onSave }: { r: CatalogueEntry; onSave: (p: { displayLabel?: string | null; source?: "system" | "agent"; hidden?: boolean }) => void }) {
  const [label, setLabel] = useState(r.displayLabel || "");
  useEffect(() => setLabel(r.displayLabel || ""), [r.displayLabel]);
  const id = `${r.status}-${r.code}`;
  return (
    <tr className={`border-b last:border-0 ${r.hidden ? "opacity-60" : ""}`} data-testid={`row-reason-${id}`}>
      <td className="px-3 py-2 text-xs capitalize">{r.status}</td>
      <td className="px-3 py-2 font-mono text-[11px] text-muted-foreground">{r.code}</td>
      <td className="px-3 py-2 text-xs">
        <span className="inline-flex items-center gap-1.5">
          {r.label}
          {r.isNew && <Badge className="text-[9px] px-1 py-0 bg-emerald-500/15 text-emerald-400 border-0">New</Badge>}
          {r.labelHistory.length > 1 && (
            <Tooltip>
              <TooltipTrigger asChild>
                <History className="w-3.5 h-3.5 text-muted-foreground cursor-help" data-testid={`icon-history-${id}`} />
              </TooltipTrigger>
              <TooltipContent>
                <div className="text-xs flex flex-col gap-0.5">
                  <span className="font-medium">Name history</span>
                  {r.labelHistory.map((h) => (
                    <span key={h.label}>{h.label} · {fmtSeen(h.firstSeen)} – {fmtSeen(h.lastSeen)}</span>
                  ))}
                </div>
              </TooltipContent>
            </Tooltip>
          )}
        </span>
      </td>
      <td className="px-3 py-2">
        <Input
          className="h-7 w-44 text-xs"
          placeholder={r.label}
          value={label}
          onChange={(e) => setLabel(e.target.value)}
          onBlur={() => label !== (r.displayLabel || "") && onSave({ displayLabel: label || null })}
          onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
          data-testid={`input-display-${id}`}
        />
      </td>
      <td className="px-3 py-2">
        <Select value={r.source} onValueChange={(v) => onSave({ source: v as "system" | "agent" })} disabled={r.code === "busyOnACall"}>
          <SelectTrigger className="h-7 w-24 text-xs" data-testid={`select-source-${id}`}><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="system">System</SelectItem>
            <SelectItem value="agent">Agent</SelectItem>
          </SelectContent>
        </Select>
      </td>
      <td className="px-3 py-2 text-xs text-muted-foreground tabular-nums">{fmtSeen(r.firstSeen)}</td>
      <td className="px-3 py-2 text-xs text-muted-foreground tabular-nums">{fmtSeen(r.lastSeen)}</td>
      <td className="px-3 py-2">
        <Switch checked={r.hidden} onCheckedChange={(v) => onSave({ hidden: v })} data-testid={`switch-hidden-${id}`} />
      </td>
    </tr>
  );
}
