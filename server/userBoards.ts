// "My boards": per-user shortcuts to the wallboards a user actually uses
// (customer dashboards, all-teams boards, single-team wallboards, group
// sub-wallboards). Powers the "My boards" home page — it is NOT access control.

import type { Express, RequestHandler } from "express";
import type pg from "pg";
import { pool } from "./db";
import {
  boardKey,
  parseBoardKey,
  type BoardInfo,
  type BoardRef,
  type MyBoardsResponse,
} from "@shared/boards";

// Created by the fresh-install bootstrap (server/bootstrapSchema.ts) and by the
// startup migration block in server/routes.ts. Foreign keys clean rows up when
// a user, customer, team or group is deleted.
export const USER_BOARDS_SCHEMA: string[] = [
  `CREATE TABLE IF NOT EXISTS user_boards (
    id serial PRIMARY KEY,
    user_id varchar NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    board_key varchar NOT NULL,
    kind varchar NOT NULL CHECK (kind IN ('customer', 'teams', 'team', 'group')),
    customer_id varchar NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
    team_id varchar,
    group_id integer REFERENCES customer_team_groups(id) ON DELETE CASCADE,
    position integer NOT NULL DEFAULT 0,
    created_at timestamp NOT NULL DEFAULT now(),
    UNIQUE (user_id, board_key),
    FOREIGN KEY (customer_id, team_id) REFERENCES customer_teams(customer_id, team_id) ON DELETE CASCADE
  )`,
  `CREATE INDEX IF NOT EXISTS idx_user_boards_user ON user_boards (user_id, position)`,
  // Older installs were created before the "teams" (all teams) board kind.
  `DO $$ BEGIN
     IF EXISTS (
       SELECT 1 FROM pg_constraint
       WHERE conname = 'user_boards_kind_check'
         AND pg_get_constraintdef(oid) NOT LIKE '%teams%'
     ) THEN
       ALTER TABLE user_boards DROP CONSTRAINT user_boards_kind_check;
       ALTER TABLE user_boards ADD CONSTRAINT user_boards_kind_check
         CHECK (kind IN ('customer', 'teams', 'team', 'group'));
     END IF;
   END $$`,
];

export function boardUrl(ref: BoardRef, groupSlug?: string): string {
  const c = encodeURIComponent(ref.customerId);
  if (ref.kind === "customer") return `/${c}`;
  if (ref.kind === "teams") return `/${c}/teams`;
  if (ref.kind === "team") return `/${c}/team/${encodeURIComponent(ref.teamId!)}`;
  return `/${c}/group/${encodeURIComponent(groupSlug ?? "")}`;
}

export interface UserBoard extends BoardInfo {
  // True when the board's customer is inactive or its team is disabled. Such
  // boards stay on the user's list (shown greyed out to admins) but are
  // hidden from the user's own My boards page.
  disabled: boolean;
}

const RESOLVE_SQL = `
  SELECT ub.user_id, ub.board_key, ub.kind, ub.customer_id, ub.team_id, ub.group_id,
         c.name AS customer_name, c.active AS customer_active,
         ct.team_name, ct.enabled AS team_enabled,
         g.name AS group_name, g.slug AS group_slug
  FROM user_boards ub
  JOIN customers c ON c.id = ub.customer_id
  LEFT JOIN customer_teams ct
    ON ub.kind = 'team' AND ct.customer_id = ub.customer_id AND ct.team_id = ub.team_id
  LEFT JOIN customer_team_groups g
    ON ub.kind = 'group' AND g.id = ub.group_id AND g.customer_id = ub.customer_id
  WHERE ub.user_id = ANY($1::varchar[])
  ORDER BY ub.user_id, ub.position, ub.id`;

function rowToBoard(r: any): UserBoard | null {
  const kind = r.kind as BoardInfo["kind"];
  const customerName: string = r.customer_name;
  let name: string;
  let disabled = !r.customer_active;
  let url: string;
  if (kind === "customer") {
    name = `${customerName} dashboard`;
    url = boardUrl({ kind, customerId: r.customer_id });
  } else if (kind === "teams") {
    name = `${customerName} all teams`;
    url = boardUrl({ kind, customerId: r.customer_id });
  } else if (kind === "team") {
    if (r.team_name == null) return null;
    name = r.team_name;
    disabled = disabled || !r.team_enabled;
    url = boardUrl({ kind, customerId: r.customer_id, teamId: r.team_id });
  } else {
    if (r.group_name == null) return null;
    name = r.group_name;
    url = boardUrl({ kind, customerId: r.customer_id, groupId: r.group_id }, r.group_slug);
  }
  return {
    key: r.board_key,
    kind,
    customerId: r.customer_id,
    customerName,
    ...(r.team_id ? { teamId: r.team_id } : {}),
    ...(r.group_id != null ? { groupId: Number(r.group_id) } : {}),
    name,
    url,
    disabled,
  };
}

// Every board on each user's list (including disabled ones), in order.
export async function getBoardsForUsers(userIds: string[]): Promise<Map<string, UserBoard[]>> {
  const out = new Map<string, UserBoard[]>();
  if (userIds.length === 0) return out;
  const result = await pool.query(RESOLVE_SQL, [userIds]);
  for (const r of result.rows) {
    const board = rowToBoard(r);
    if (!board) continue;
    const list = out.get(r.user_id) ?? [];
    list.push(board);
    out.set(r.user_id, list);
  }
  return out;
}

// The user's usable boards (missing/disabled skipped).
export async function getMyBoards(userId: string): Promise<MyBoardsResponse> {
  const all = (await getBoardsForUsers([userId])).get(userId) ?? [];
  const boards: BoardInfo[] = all
    .filter((b) => !b.disabled)
    .map(({ disabled: _d, ...b }) => b);
  return { boards };
}

// All boards an admin can assign: active customers' dashboards, their
// all-teams boards, their enabled teams, and their groups. Grouped by customer (customer name order).
export async function listSelectableBoards(): Promise<BoardInfo[]> {
  const [customers, teams, groups] = await Promise.all([
    pool.query("SELECT id, name FROM customers WHERE active = true ORDER BY LOWER(name)"),
    pool.query(
      `SELECT ct.customer_id, ct.team_id, ct.team_name FROM customer_teams ct
       JOIN customers c ON c.id = ct.customer_id AND c.active = true
       WHERE ct.enabled = true ORDER BY LOWER(ct.team_name)`
    ),
    pool.query(
      `SELECT g.id, g.customer_id, g.name, g.slug FROM customer_team_groups g
       JOIN customers c ON c.id = g.customer_id AND c.active = true
       ORDER BY LOWER(g.name)`
    ),
  ]);
  const boards: BoardInfo[] = [];
  for (const c of customers.rows) {
    const customerRef: BoardRef = { kind: "customer", customerId: c.id };
    boards.push({
      key: boardKey(customerRef), kind: "customer", customerId: c.id, customerName: c.name,
      name: `${c.name} dashboard`, url: boardUrl(customerRef),
    });
    const teamsRef: BoardRef = { kind: "teams", customerId: c.id };
    boards.push({
      key: boardKey(teamsRef), kind: "teams", customerId: c.id, customerName: c.name,
      name: `${c.name} all teams`, url: boardUrl(teamsRef),
    });
    for (const g of groups.rows.filter((g: any) => g.customer_id === c.id)) {
      const ref: BoardRef = { kind: "group", customerId: c.id, groupId: g.id };
      boards.push({
        key: boardKey(ref), kind: "group", customerId: c.id, customerName: c.name,
        groupId: g.id, name: g.name, url: boardUrl(ref, g.slug),
      });
    }
    for (const t of teams.rows.filter((t: any) => t.customer_id === c.id)) {
      const ref: BoardRef = { kind: "team", customerId: c.id, teamId: t.team_id };
      boards.push({
        key: boardKey(ref), kind: "team", customerId: c.id, customerName: c.name,
        teamId: t.team_id, name: t.team_name, url: boardUrl(ref),
      });
    }
  }
  return boards;
}

// Validates board keys: each must parse and point at an existing board.
// Returns the parsed refs (deduplicated, order kept) or the first bad key.
export async function validateBoardKeys(
  keys: unknown,
  opts: { requireUsable?: boolean } = {}
): Promise<{ ok: true; refs: BoardRef[] } | { ok: false; error: string }> {
  if (!Array.isArray(keys)) return { ok: false, error: "boards must be an array of board keys" };
  if (keys.length > 100) return { ok: false, error: "Too many boards" };
  const seen = new Set<string>();
  const refs: BoardRef[] = [];
  for (const key of keys) {
    const ref = parseBoardKey(key);
    if (!ref) return { ok: false, error: `Invalid board: ${String(key)}` };
    const k = boardKey(ref);
    if (seen.has(k)) continue;
    seen.add(k);
    let exists: any;
    if (ref.kind === "customer" || ref.kind === "teams") {
      exists = (await pool.query("SELECT active AS usable FROM customers WHERE id = $1", [ref.customerId])).rows[0];
    } else if (ref.kind === "team") {
      exists = (await pool.query(
        `SELECT (c.active AND ct.enabled) AS usable FROM customer_teams ct
         JOIN customers c ON c.id = ct.customer_id
         WHERE ct.customer_id = $1 AND ct.team_id = $2`,
        [ref.customerId, ref.teamId]
      )).rows[0];
    } else {
      exists = (await pool.query(
        `SELECT c.active AS usable FROM customer_team_groups g
         JOIN customers c ON c.id = g.customer_id
         WHERE g.id = $1 AND g.customer_id = $2`,
        [ref.groupId, ref.customerId]
      )).rows[0];
    }
    if (!exists) return { ok: false, error: `Board not found: ${k}` };
    if (opts.requireUsable && !exists.usable) return { ok: false, error: "That board is disabled" };
    refs.push(ref);
  }
  return { ok: true, refs };
}

// Replaces a user's whole list (admin edit / user creation). Refs must
// already be validated.
export async function setUserBoards(userId: string, refs: BoardRef[]): Promise<void> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("DELETE FROM user_boards WHERE user_id = $1", [userId]);
    for (let i = 0; i < refs.length; i++) {
      await insertBoard(client, userId, refs[i], i);
    }
    await client.query("COMMIT");
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

async function insertBoard(q: pg.Pool | pg.PoolClient, userId: string, ref: BoardRef, position: number) {
  await q.query(
    `INSERT INTO user_boards (user_id, board_key, kind, customer_id, team_id, group_id, position)
     VALUES ($1, $2, $3, $4, $5, $6, $7) ON CONFLICT (user_id, board_key) DO NOTHING`,
    [userId, boardKey(ref), ref.kind, ref.customerId, ref.kind === "team" ? ref.teamId : null,
     ref.kind === "group" ? ref.groupId : null, position]
  );
}

export async function addUserBoard(userId: string, ref: BoardRef): Promise<void> {
  const next = await pool.query(
    "SELECT COALESCE(MAX(position) + 1, 0) AS pos FROM user_boards WHERE user_id = $1",
    [userId]
  );
  await insertBoard(pool, userId, ref, Number(next.rows[0].pos));
}

export async function removeUserBoard(userId: string, key: string): Promise<void> {
  await pool.query("DELETE FROM user_boards WHERE user_id = $1 AND board_key = $2", [userId, key]);
}

// Signed-in user endpoints: read and edit their own "My boards" list.
export function registerMyBoardsRoutes(app: Express, isAuthenticated: RequestHandler): void {
  const userIdOf = (req: any): string | null => req.user?.claims?.sub ?? null;

  app.get("/api/me/boards", isAuthenticated, async (req, res) => {
    const userId = userIdOf(req);
    if (!userId) return res.status(401).json({ message: "Unauthorized" });
    res.json(await getMyBoards(userId));
  });

  // Directory of every active board, for any signed-in user to browse and
  // pin. Navigation only — every board is viewable by everyone today.
  app.get("/api/boards", isAuthenticated, async (_req, res) => {
    res.json(await listSelectableBoards());
  });

  app.post("/api/me/boards", isAuthenticated, async (req, res) => {
    const userId = userIdOf(req);
    if (!userId) return res.status(401).json({ message: "Unauthorized" });
    const v = await validateBoardKeys([req.body?.board], { requireUsable: true });
    if (!v.ok) return res.status(400).json({ error: v.error });
    try {
      await addUserBoard(userId, v.refs[0]);
    } catch (err: any) {
      // FK violation: the user row no longer exists.
      if (err?.code === "23503") return res.status(404).json({ error: "User not found" });
      throw err;
    }
    res.json(await getMyBoards(userId));
  });

  app.delete("/api/me/boards", isAuthenticated, async (req, res) => {
    const userId = userIdOf(req);
    if (!userId) return res.status(401).json({ message: "Unauthorized" });
    const key = typeof req.query.board === "string" ? req.query.board : req.body?.board;
    const ref = parseBoardKey(key);
    if (!ref) return res.status(400).json({ error: "Invalid board" });
    await removeUserBoard(userId, boardKey(ref));
    res.json(await getMyBoards(userId));
  });
}
