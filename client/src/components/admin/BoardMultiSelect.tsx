import { useMemo, useState } from "react";
import { Search, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import type { BoardInfo } from "@shared/boards";

const KIND_LABEL: Record<BoardInfo["kind"], string> = {
  customer: "Dashboard",
  teams: "All teams",
  team: "Team",
  group: "Group",
};

interface BoardMultiSelectProps {
  // Every assignable board (from /api/admin/boards).
  options: BoardInfo[];
  // Selected board keys, in order.
  value: string[];
  onChange: (keys: string[]) => void;
  // Boards already assigned that are not assignable any more (e.g. the team
  // was disabled). Shown as removable chips so saving never silently drops
  // them without the admin seeing it.
  extraSelected?: (BoardInfo & { disabled?: boolean })[];
  idPrefix?: string;
}

// Searchable, customer-grouped checklist of boards for a user's "My boards".
export function BoardMultiSelect({ options, value, onChange, extraSelected = [], idPrefix = "boards" }: BoardMultiSelectProps) {
  const [search, setSearch] = useState("");
  const selected = new Set(value);

  const byKey = useMemo(() => {
    const m = new Map<string, BoardInfo & { disabled?: boolean }>();
    for (const b of extraSelected) m.set(b.key, b);
    for (const b of options) m.set(b.key, b);
    return m;
  }, [options, extraSelected]);

  const groups = useMemo(() => {
    const q = search.trim().toLowerCase();
    const out: { customerName: string; boards: BoardInfo[] }[] = [];
    for (const b of options) {
      if (q && !b.name.toLowerCase().includes(q) && !b.customerName.toLowerCase().includes(q)) continue;
      let g = out.find((x) => x.customerName === b.customerName && x.boards[0]?.customerId === b.customerId);
      if (!g) {
        g = { customerName: b.customerName, boards: [] };
        out.push(g);
      }
      g.boards.push(b);
    }
    return out;
  }, [options, search]);

  const toggle = (key: string, on: boolean) => {
    if (on) onChange(selected.has(key) ? value : [...value, key]);
    else onChange(value.filter((k) => k !== key));
  };

  return (
    <div className="flex flex-col gap-2" data-testid={`${idPrefix}-multiselect`}>
      {value.length > 0 && (
        <div className="flex flex-wrap gap-1.5" data-testid={`${idPrefix}-selected`}>
          {value.map((key) => {
            const b = byKey.get(key);
            return (
              <Badge key={key} variant="secondary" className={`gap-1 pr-1 ${b?.disabled ? "opacity-60" : ""}`}>
                <span className="truncate max-w-[220px]">
                  {b ? b.name : "Unknown board"}
                  {b?.disabled ? " (disabled)" : ""}
                </span>
                <button
                  type="button"
                  className="rounded-sm hover:bg-muted p-0.5"
                  onClick={() => toggle(key, false)}
                  aria-label="Remove board"
                  data-testid={`${idPrefix}-remove-${key}`}
                >
                  <X className="w-3 h-3" />
                </button>
              </Badge>
            );
          })}
        </div>
      )}
      <div className="relative">
        <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
        <Input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search boards…"
          className="pl-8 h-8 text-sm"
          data-testid={`${idPrefix}-search`}
        />
      </div>
      <div className="max-h-56 overflow-auto rounded-md border p-1">
        {groups.length === 0 ? (
          <p className="text-xs text-muted-foreground p-2">
            {options.length === 0 ? "No boards available yet." : "No boards match your search."}
          </p>
        ) : (
          groups.map((g) => (
            <div key={`${g.boards[0].customerId}`} className="mb-1">
              <div className="px-2 pt-1.5 pb-1 text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
                {g.customerName}
              </div>
              {g.boards.map((b) => {
                const id = `${idPrefix}-opt-${b.key}`;
                return (
                  <label
                    key={b.key}
                    htmlFor={id}
                    className="flex items-center gap-2 px-2 py-1.5 rounded-sm hover-elevate cursor-pointer"
                  >
                    <Checkbox
                      id={id}
                      checked={selected.has(b.key)}
                      onCheckedChange={(c) => toggle(b.key, c === true)}
                      data-testid={`${idPrefix}-option-${b.key}`}
                    />
                    <span className="text-sm truncate flex-1">{b.name}</span>
                    <span className="text-[11px] text-muted-foreground">{KIND_LABEL[b.kind]}</span>
                  </label>
                );
              })}
            </div>
          ))
        )}
      </div>
    </div>
  );
}
