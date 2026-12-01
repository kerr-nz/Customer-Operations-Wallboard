// "My boards" — per-user shortcuts to the wallboards they actually use.
// This is a navigation/shortcut feature only, NOT access control.
//
// A board is identified by a stable string key:
//   customer:<customerId>                 → /<customerId>
//   teams:<customerId>                    → /<customerId>/teams  (all teams)
//   team:<customerId>:<teamId>            → /<customerId>/team/<teamId>
//   group:<customerId>:<groupId>          → /<customerId>/group/<slug>
// Customer ids are lowercase alphanumeric + hyphens (no colons), so the
// customer id is always the second segment; a team id may contain anything.

export type BoardKind = "customer" | "teams" | "team" | "group";

export interface BoardRef {
  kind: BoardKind;
  customerId: string;
  teamId?: string;
  groupId?: number;
}

export interface BoardInfo {
  key: string;
  kind: BoardKind;
  customerId: string;
  customerName: string;
  teamId?: string;
  groupId?: number;
  name: string;
  url: string;
}

export interface MyBoardsResponse {
  boards: BoardInfo[];
}

export const MY_BOARDS_PATH = "/my-boards";

export function boardKey(ref: BoardRef): string {
  if (ref.kind === "customer") return `customer:${ref.customerId}`;
  if (ref.kind === "teams") return `teams:${ref.customerId}`;
  if (ref.kind === "team") return `team:${ref.customerId}:${ref.teamId ?? ""}`;
  return `group:${ref.customerId}:${ref.groupId ?? ""}`;
}

export function parseBoardKey(key: unknown): BoardRef | null {
  if (typeof key !== "string" || key.length > 300) return null;
  const first = key.indexOf(":");
  if (first < 0) return null;
  const kind = key.slice(0, first);
  const rest = key.slice(first + 1);
  if (kind === "customer" || kind === "teams") {
    return rest && !rest.includes(":") ? { kind, customerId: rest } : null;
  }
  const second = rest.indexOf(":");
  if (second <= 0) return null;
  const customerId = rest.slice(0, second);
  const tail = rest.slice(second + 1);
  if (!tail) return null;
  if (kind === "team") return { kind, customerId, teamId: tail };
  if (kind === "group") {
    if (!/^\d+$/.test(tail)) return null;
    return { kind, customerId, groupId: Number(tail) };
  }
  return null;
}
