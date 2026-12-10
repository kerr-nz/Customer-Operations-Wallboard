// HTTP API for the agent performance reports. Every report endpoint requires
// a logged-in user (the IP allowlist never grants access to these reports);
// changing reason settings requires an admin. The board sentiment totals are
// the exception: they feed the team/group wallboards, so they use the same
// view gate as the wallboards themselves.

import type { Express, RequestHandler } from "express";
import type pg from "pg";
import {
  LOG_RETENTION_DAYS,
  ON_A_CALL_CODE,
  SUMMARY_RETENTION_DAYS,
  type DaySummary,
  type ReasonCatalogueEntry,
} from "@shared/agentAnalytics";
import { addDays, daysBetween, localDate, zonedDayStart } from "./compute";
import {
  computeDayLive,
  getCatalogue,
  getLogDisplayNames,
  getRapidToggleSecondsCached,
  getRoster,
  getRosterEmails,
  getSummaries,
  setRapidToggleSeconds,
  updateCatalogueEntry,
} from "./store";
import { boardSentimentForDay, negativeByTeam, uniqueBoardUsers } from "./sentiment";

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

interface Deps {
  pool: pg.Pool;
  requireAuthorized: RequestHandler;
  isAuthenticated: RequestHandler;
  isAuthorizedAdmin: RequestHandler;
  getCustomerTimezone: (customerId: string) => Promise<string | null>;
  // Wallboard view gate (logged in, or IP allowlisted for the customer).
  canViewCustomer: RequestHandler;
  // Members of a team according to the live team availability state.
  getLiveTeamMemberIds: (customerId: string, teamId: string) => string[];
}

// The set of teams a report covers: a sub-wallboard (group) of teams, or a
// single team opened from its own wallboard. Both use the same report logic.
interface ScopeInfo {
  kind: "group" | "team";
  name: string;
  slug: string;
  teams: { teamId: string; teamName: string }[];
}

const GROUP_BASE = "/api/customers/:customerId/groups/:slug/agent-report";
const TEAM_BASE = "/api/customers/:customerId/teams/:teamId/agent-report";

type Totals = { available: number; onCall: number; busy: number; offline: number; noData: number };

function emptyTotals(): Totals {
  return { available: 0, onCall: 0, busy: 0, offline: 0, noData: 0 };
}

function addTotals(t: Totals, s: DaySummary) {
  t.available += s.available;
  t.onCall += s.onCall;
  t.busy += s.busy;
  t.offline += s.offline;
  t.noData += s.noData;
}

function pctOfLoggedIn(t: Totals) {
  const li = t.available + t.onCall + t.busy;
  const p = (n: number) => (li > 0 ? Math.round((n / li) * 1000) / 10 : null);
  return { loggedIn: li, available: p(t.available), onCall: p(t.onCall), busy: p(t.busy), offline: t.offline };
}

export function registerAgentAnalyticsRoutes(app: Express, deps: Deps) {
  const { pool, requireAuthorized, isAuthenticated, isAuthorizedAdmin, getCustomerTimezone, canViewCustomer, getLiveTeamMemberIds } = deps;

  async function loadGroup(customerId: string, slug: string): Promise<ScopeInfo | null> {
    const g = await pool.query("SELECT id, name, slug FROM customer_team_groups WHERE customer_id = $1 AND slug = $2", [customerId, slug]);
    if (!g.rows.length) return null;
    const t = await pool.query(
      `SELECT ct.team_id, ct.team_name FROM customer_team_group_members m
       JOIN customer_teams ct ON ct.customer_id = m.customer_id AND ct.team_id = m.team_id AND ct.enabled = true
       WHERE m.group_id = $1 ORDER BY ct.team_name`,
      [g.rows[0].id],
    );
    return {
      kind: "group",
      name: g.rows[0].name,
      slug: g.rows[0].slug,
      teams: t.rows.map((x: any) => ({ teamId: x.team_id, teamName: x.team_name })),
    };
  }

  async function loadTeam(customerId: string, teamId: string): Promise<ScopeInfo | null> {
    const t = await pool.query(
      "SELECT team_id, team_name FROM customer_teams WHERE customer_id = $1 AND team_id = $2 AND enabled = true",
      [customerId, teamId],
    );
    if (!t.rows.length) return null;
    const team = { teamId: t.rows[0].team_id as string, teamName: (t.rows[0].team_name as string) || (t.rows[0].team_id as string) };
    return { kind: "team", name: team.teamName, slug: team.teamId, teams: [team] };
  }

  function parseRange(q: any, tz: string): { from: string; to: string } | string {
    const today = localDate(Date.now(), tz);
    const from = typeof q.from === "string" && DATE_RE.test(q.from) ? q.from : today;
    const to = typeof q.to === "string" && DATE_RE.test(q.to) ? q.to : today;
    if (from > to) return "Start date must be before end date";
    const oldest = addDays(today, -SUMMARY_RETENTION_DAYS);
    if (to < oldest) return "Daily summaries are kept for one year";
    return { from: from < oldest ? oldest : from, to: to > today ? today : to };
  }

  // Common context for report endpoints. Routes under GROUP_BASE carry a
  // :slug param, routes under TEAM_BASE a :teamId param; either way the
  // handlers see a scope with a name and a list of teams.
  async function context(req: any, res: any) {
    const { customerId } = req.params;
    const tz = await getCustomerTimezone(customerId);
    if (!tz) {
      res.status(404).json({ error: "Customer not found" });
      return null;
    }
    const isTeam = typeof req.params.teamId === "string";
    const group = isTeam ? await loadTeam(customerId, req.params.teamId) : await loadGroup(customerId, req.params.slug);
    if (!group) {
      res.status(404).json({ error: isTeam ? "Team not found" : "Sub-wallboard not found" });
      return null;
    }
    return { customerId: customerId as string, tz, group };
  }

  const scopeJson = (g: ScopeInfo) => ({ kind: g.kind, name: g.name, slug: g.slug, teams: g.teams });

  function catalogueIndex(cat: ReasonCatalogueEntry[]) {
    const m = new Map<string, ReasonCatalogueEntry>();
    for (const c of cat) m.set(`${c.status}:${c.code}`, c);
    return m;
  }

  function reasonName(idx: Map<string, ReasonCatalogueEntry>, status: string, code: string) {
    if (!code) return "No reason given";
    if (code === ON_A_CALL_CODE) return "On a call";
    const c = idx.get(`${status}:${code}`);
    return c?.displayLabel || c?.label || code;
  }

  // --- Team summary ---------------------------------------------------------
  const summaryHandler: RequestHandler = async (req: any, res) => {
    try {
      const ctx = await context(req, res);
      if (!ctx) return;
      const { customerId, tz, group } = ctx;
      const range = parseRange(req.query, tz);
      if (typeof range === "string") return res.status(400).json({ error: range });
      const teamFilter = typeof req.query.teamId === "string" && req.query.teamId ? req.query.teamId : null;
      const agentFilter = typeof req.query.agentId === "string" && req.query.agentId ? req.query.agentId : null;
      const teamIds = group.teams.map((t) => t.teamId).filter((t) => !teamFilter || t === teamFilter);

      const dates = daysBetween(range.from, range.to);
      const len = dates.length;
      const prevTo = addDays(range.from, -1);
      const prevFrom = addDays(range.from, -len);
      const prevDates = daysBetween(prevFrom, prevTo);

      const [roster, prevRoster, cat] = await Promise.all([
        getRoster(customerId, teamIds, dates),
        getRoster(customerId, teamIds, prevDates),
        getCatalogue(customerId),
      ]);
      const idx = catalogueIndex(cat);

      // Agents in scope (counted once even when in several teams).
      const agents = new Map<string, { userId: string; displayName: string; teamIds: Set<string> }>();
      for (const day of Array.from(roster.values())) {
        for (const e of Array.from(day.values())) {
          let a = agents.get(e.userId);
          if (!a) agents.set(e.userId, (a = { userId: e.userId, displayName: e.displayName, teamIds: new Set() }));
          e.teamIds.forEach((t) => a!.teamIds.add(t));
          a.displayName = e.displayName;
        }
      }
      const allAgentList = Array.from(agents.values()).sort((a, b) => a.displayName.localeCompare(b.displayName));
      const userIds = allAgentList.map((a) => a.userId).filter((u) => !agentFilter || u === agentFilter);
      const prevUserIds = new Set<string>();
      for (const day of Array.from(prevRoster.values())) for (const u of Array.from(day.keys())) prevUserIds.add(u);

      const [sums, prevSums, names, emails] = await Promise.all([
        getSummaries(customerId, tz, userIds, dates),
        getSummaries(customerId, tz, Array.from(prevUserIds).filter((u) => !agentFilter || u === agentFilter), prevDates),
        getLogDisplayNames(customerId, userIds),
        getRosterEmails(customerId, userIds),
      ]);

      // Only count days the agent was on the roster for these teams.
      const inRoster = (s: DaySummary, r: Map<string, Map<string, unknown>>) => r.get(s.date)?.has(s.userId) ?? false;
      const cur = sums.filter((s) => inRoster(s, roster));
      const prev = prevSums.filter((s) => inRoster(s, prevRoster));

      const curTotals = emptyTotals();
      cur.forEach((s) => addTotals(curTotals, s));
      const prevTotals = emptyTotals();
      prev.forEach((s) => addTotals(prevTotals, s));

      const byDay = new Map<string, Totals>(dates.map((d) => [d, emptyTotals()]));
      for (const s of cur) addTotals(byDay.get(s.date)!, s);

      const perAgent = new Map<string, { totals: Totals; rapid: number; missed: number; changes: number; reasons: Map<string, number>; days: number; positive: number; neutral: number; negative: number }>();
      for (const s of cur) {
        let a = perAgent.get(s.userId);
        if (!a) perAgent.set(s.userId, (a = { totals: emptyTotals(), rapid: 0, missed: 0, changes: 0, reasons: new Map(), days: 0, positive: 0, neutral: 0, negative: 0 }));
        addTotals(a.totals, s);
        a.rapid += s.rapidToggles;
        a.missed += s.missedOffers;
        a.positive += s.positive || 0;
        a.neutral += s.neutral || 0;
        a.negative += s.negative || 0;
        a.changes += s.changes;
        a.days += 1;
        for (const [k, v] of Object.entries(s.reasons)) {
          if (!k.startsWith("busy:") || k === `busy:${ON_A_CALL_CODE}`) continue;
          a.reasons.set(k, (a.reasons.get(k) || 0) + v.seconds);
        }
      }

      const rows = userIds.map((uid) => {
        const meta = agents.get(uid)!;
        const a = perAgent.get(uid);
        let top: { code: string; label: string; seconds: number } | null = null;
        if (a) {
          for (const [k, secs] of Array.from(a.reasons.entries())) {
            if (!top || secs > top.seconds) {
              const code = k.slice(5);
              top = { code, label: reasonName(idx, "busy", code), seconds: secs };
            }
          }
        }
        const t = a?.totals || emptyTotals();
        const p = pctOfLoggedIn(t);
        return {
          userId: uid,
          displayName: names.get(uid) || meta.displayName,
          email: emails.get(uid) || null,
          teamIds: Array.from(meta.teamIds),
          hasActivity: !!a,
          loggedIn: p.loggedIn,
          available: t.available,
          onCall: t.onCall,
          busy: t.busy,
          offline: t.offline,
          noData: t.noData,
          pctAvailable: p.available,
          pctOnCall: p.onCall,
          pctBusy: p.busy,
          topBusyReason: top,
          rapidToggles: a?.rapid || 0,
          missedOffers: a?.missed || 0,
          positive: a?.positive || 0,
          neutral: a?.neutral || 0,
          negative: a?.negative || 0,
          changes: a?.changes || 0,
        };
      });

      res.json({
        group: scopeJson(group),
        timezone: tz,
        today: localDate(Date.now(), tz),
        logRetentionDays: LOG_RETENTION_DAYS,
        summaryRetentionDays: SUMMARY_RETENTION_DAYS,
        range: { ...range, days: len },
        previous: { from: prevFrom, to: prevTo },
        kpis: { current: pctOfLoggedIn(curTotals), previous: pctOfLoggedIn(prevTotals), noData: curTotals.noData },
        days: dates.map((d) => ({ date: d, ...byDay.get(d)! })),
        agents: rows,
        allAgents: allAgentList.map((a) => ({ userId: a.userId, displayName: names.get(a.userId) || a.displayName })),
      });
    } catch (err) {
      console.error("[agent-report] summary failed:", err);
      res.status(500).json({ error: "Failed to build report" });
    }
  };

  // --- Agent day detail --------------------------------------------------------
  const dayHandler: RequestHandler = async (req: any, res) => {
    try {
      const ctx = await context(req, res);
      if (!ctx) return;
      const { customerId, tz, group } = ctx;
      const userId = String(req.params.userId);
      const today = localDate(Date.now(), tz);
      const date = typeof req.query.date === "string" && DATE_RE.test(req.query.date) ? req.query.date : today;
      if (date > today) return res.status(400).json({ error: "That day hasn't happened yet" });
      const oldestLog = addDays(today, -LOG_RETENTION_DAYS);
      const inLogWindow = date >= oldestLog;

      const teamIds = group.teams.map((t) => t.teamId);
      const [roster, cat, names] = await Promise.all([
        getRoster(customerId, teamIds, [date]),
        getCatalogue(customerId),
        getLogDisplayNames(customerId, [userId]),
      ]);
      const idx = catalogueIndex(cat);
      const entry = roster.get(date)?.get(userId);
      const teams = group.teams.filter((t) => entry?.teamIds.includes(t.teamId));

      let summary: DaySummary | null = null;
      let segments: any[] = [];
      let log: any[] = [];
      if (inLogWindow) {
        const res2 = await computeDayLive(customerId, tz, [userId], date);
        const r = res2.get(userId);
        if (r) {
          summary = r.summary;
          segments = r.segments;
          log = r.log.map((l) => ({
            ...l,
            reasonName: l.reasonCode ? reasonName(idx, l.status === "ringing" ? "available" : l.status, l.reasonCode) : null,
          }));
        }
      } else {
        const s = await getSummaries(customerId, tz, [userId], [date]);
        summary = s[0] || null;
      }

      const reasons = summary
        ? Object.entries(summary.reasons).map(([k, v]) => {
            const [status, code] = [k.slice(0, k.indexOf(":")), k.slice(k.indexOf(":") + 1)];
            const c = idx.get(`${status}:${code}`);
            return {
              status,
              code,
              label: reasonName(idx, status, code),
              source: code === ON_A_CALL_CODE ? "system" : c?.source || (code ? "agent" : null),
              seconds: v.seconds,
              count: v.count,
            };
          })
        : [];

      res.json({
        userId,
        displayName: names.get(userId) || entry?.displayName || summary?.displayName || userId,
        teams,
        date,
        dayStart: zonedDayStart(date, tz),
        dayEnd: zonedDayStart(addDays(date, 1), tz),
        now: Date.now(),
        today,
        timezone: tz,
        inLogWindow,
        logRetentionDays: LOG_RETENTION_DAYS,
        rapidToggleSeconds: getRapidToggleSecondsCached(),
        summary,
        segments,
        log,
        reasons,
      });
    } catch (err) {
      console.error("[agent-report] agent day failed:", err);
      res.status(500).json({ error: "Failed to load agent day" });
    }
  };

  // --- Reasons report ---------------------------------------------------------
  const reasonsHandler: RequestHandler = async (req: any, res) => {
    try {
      const ctx = await context(req, res);
      if (!ctx) return;
      const { customerId, tz, group } = ctx;
      const range = parseRange(req.query, tz);
      if (typeof range === "string") return res.status(400).json({ error: range });
      const teamFilter = typeof req.query.teamId === "string" && req.query.teamId ? req.query.teamId : null;
      const teamIds = group.teams.map((t) => t.teamId).filter((t) => !teamFilter || t === teamFilter);
      const dates = daysBetween(range.from, range.to);
      const [roster, cat] = await Promise.all([getRoster(customerId, teamIds, dates), getCatalogue(customerId)]);
      const idx = catalogueIndex(cat);
      const userIds = new Set<string>();
      for (const day of Array.from(roster.values())) for (const u of Array.from(day.keys())) userIds.add(u);
      const sums = (await getSummaries(customerId, tz, Array.from(userIds), dates)).filter((s) => roster.get(s.date)?.has(s.userId));

      const agg = new Map<string, { seconds: number; count: number; agents: Set<string> }>();
      const byTeam = new Map<string, Map<string, number>>();
      let onCall = { seconds: 0, count: 0 };
      for (const s of sums) {
        const teamsOfAgent = roster.get(s.date)?.get(s.userId)?.teamIds || [];
        for (const [k, v] of Object.entries(s.reasons)) {
          if (k === `busy:${ON_A_CALL_CODE}`) {
            onCall = { seconds: onCall.seconds + v.seconds, count: onCall.count + v.count };
            continue;
          }
          let a = agg.get(k);
          if (!a) agg.set(k, (a = { seconds: 0, count: 0, agents: new Set() }));
          a.seconds += v.seconds;
          a.count += v.count;
          if (v.seconds > 0 || v.count > 0) a.agents.add(s.userId);
          if (k.startsWith("busy:")) {
            for (const t of teamsOfAgent) {
              let m = byTeam.get(t);
              if (!m) byTeam.set(t, (m = new Map()));
              m.set(k, (m.get(k) || 0) + v.seconds);
            }
          }
        }
      }

      const build = (status: "busy" | "offline") => {
        const rows: any[] = [];
        const seen = new Set<string>();
        for (const [k, v] of Array.from(agg.entries())) {
          if (!k.startsWith(status + ":")) continue;
          const code = k.slice(status.length + 1);
          seen.add(code);
          const c = idx.get(k);
          if (c?.hidden) continue;
          rows.push({
            code,
            label: reasonName(idx, status, code),
            source: code ? c?.source || "agent" : null,
            seconds: v.seconds,
            count: v.count,
            avgSeconds: v.count > 0 ? Math.round(v.seconds / v.count) : null,
            agents: v.agents.size,
          });
        }
        // Catalogue reasons that weren't used in the range still appear.
        for (const c of cat) {
          if (c.status !== status || c.hidden || seen.has(c.code) || c.code === ON_A_CALL_CODE) continue;
          rows.push({ code: c.code, label: c.displayLabel || c.label, source: c.source, seconds: 0, count: 0, avgSeconds: null, agents: 0 });
        }
        rows.sort((a, b) => b.seconds - a.seconds);
        return rows;
      };

      res.json({
        group: scopeJson(group),
        range: { ...range, days: dates.length },
        today: localDate(Date.now(), tz),
        agentCount: userIds.size,
        onCall,
        busy: build("busy"),
        offline: build("offline"),
        byTeam: group.teams
          .filter((t) => teamIds.includes(t.teamId))
          .map((t) => ({
            teamId: t.teamId,
            teamName: t.teamName,
            reasons: Array.from(byTeam.get(t.teamId)?.entries() || [])
              .map(([k, secs]) => ({ code: k.slice(5), label: reasonName(idx, "busy", k.slice(5)), seconds: secs }))
              .sort((a, b) => b.seconds - a.seconds),
          })),
      });
    } catch (err) {
      console.error("[agent-report] reasons failed:", err);
      res.status(500).json({ error: "Failed to build reasons report" });
    }
  };

  // Same handlers for a group (sub-wallboard) and for a single team.
  for (const base of [GROUP_BASE, TEAM_BASE]) {
    app.get(`${base}/summary`, requireAuthorized, summaryHandler);
    app.get(`${base}/agent/:userId/day`, requireAuthorized, dayHandler);
    app.get(`${base}/reasons`, requireAuthorized, reasonsHandler);
  }

  // --- Board sentiment (team / group wallboards) --------------------------------
  // Today's sentiment for the users who are members of the board's teams today
  // (recorded roster plus the live team state), each user counted once.
  // `negativeByTeam` gives, per team, today's negative calls by that team's
  // members (roster + live), including calls they handled on other teams.
  async function boardSentiment(customerId: string, tz: string, teamIds: string[]) {
    const today = localDate(Date.now(), tz);
    const roster = await getRoster(customerId, teamIds, [today]);
    const day = roster.get(today);
    const membersByTeam = new Map<string, Set<string>>();
    for (const t of teamIds) membersByTeam.set(t, new Set(getLiveTeamMemberIds(customerId, t)));
    for (const e of Array.from(day?.values() || [])) {
      for (const t of e.teamIds) membersByTeam.get(t)?.add(e.userId);
    }
    const users = uniqueBoardUsers(membersByTeam.values());
    const { total, byUser } = await boardSentimentForDay(pool, customerId, users, today, tz);
    return {
      date: today,
      users: users.length,
      ...total,
      byUser: Object.fromEntries(byUser),
      negativeByTeam: negativeByTeam(membersByTeam, byUser),
    };
  }

  app.get("/api/customers/:customerId/all-teams/sentiment", canViewCustomer, async (req: any, res) => {
    try {
      const customerId = String(req.params.customerId);
      const tz = await getCustomerTimezone(customerId);
      if (!tz) return res.status(404).json({ error: "Customer not found" });
      const r = await pool.query("SELECT team_id FROM customer_teams WHERE customer_id = $1 AND enabled = true", [customerId]);
      res.json(await boardSentiment(customerId, tz, r.rows.map((x: any) => String(x.team_id))));
    } catch (err) {
      console.error("[agent-report] all-teams sentiment failed:", err);
      res.status(500).json({ error: "Failed to load sentiment" });
    }
  });

  app.get("/api/customers/:customerId/teams/:teamId/sentiment", canViewCustomer, async (req: any, res) => {
    try {
      const tz = await getCustomerTimezone(req.params.customerId);
      if (!tz) return res.status(404).json({ error: "Customer not found" });
      res.json(await boardSentiment(req.params.customerId, tz, [String(req.params.teamId)]));
    } catch (err) {
      console.error("[agent-report] team sentiment failed:", err);
      res.status(500).json({ error: "Failed to load sentiment" });
    }
  });

  app.get("/api/customers/:customerId/groups/:slug/sentiment", canViewCustomer, async (req: any, res) => {
    try {
      const ctx = await context(req, res);
      if (!ctx) return;
      res.json(await boardSentiment(ctx.customerId, ctx.tz, ctx.group.teams.map((t) => t.teamId)));
    } catch (err) {
      console.error("[agent-report] group sentiment failed:", err);
      res.status(500).json({ error: "Failed to load sentiment" });
    }
  });

  // --- Reason catalogue: one list per company, admin only ------------------------
  app.get("/api/admin/customers/:customerId/agent-reasons", isAuthenticated, isAuthorizedAdmin, async (req: any, res) => {
    try {
      res.json({ reasons: await getCatalogue(req.params.customerId) });
    } catch (err) {
      console.error("[agent-report] catalogue failed:", err);
      res.status(500).json({ error: "Failed to load reasons" });
    }
  });

  app.patch("/api/admin/customers/:customerId/agent-reasons", isAuthenticated, isAuthorizedAdmin, async (req: any, res) => {
    const { status, code, displayLabel, source, hidden } = req.body || {};
    if (typeof status !== "string" || typeof code !== "string") return res.status(400).json({ error: "status and code are required" });
    if (source !== undefined && source !== null && source !== "system" && source !== "agent") {
      return res.status(400).json({ error: "source must be system or agent" });
    }
    if (displayLabel !== undefined && displayLabel !== null && (typeof displayLabel !== "string" || displayLabel.length > 100)) {
      return res.status(400).json({ error: "Display name must be text up to 100 characters" });
    }
    try {
      const ok = await updateCatalogueEntry(req.params.customerId, status, code, {
        displayLabel,
        source,
        hidden: hidden === undefined ? undefined : !!hidden,
      });
      if (!ok) return res.status(404).json({ error: "Reason not found" });
      res.json({ ok: true });
    } catch (err) {
      console.error("[agent-report] catalogue update failed:", err);
      res.status(500).json({ error: "Failed to update reason" });
    }
  });

  app.get("/api/admin/agent-analytics/settings", isAuthenticated, isAuthorizedAdmin, (_req, res) => {
    res.json({ rapidToggleSeconds: getRapidToggleSecondsCached() });
  });

  app.patch("/api/admin/agent-analytics/settings", isAuthenticated, isAuthorizedAdmin, async (req: any, res) => {
    const n = Number(req.body?.rapidToggleSeconds);
    if (!Number.isInteger(n) || n < 5 || n > 600) return res.status(400).json({ error: "Rapid toggle window must be 5–600 seconds" });
    try {
      await setRapidToggleSeconds(n);
      res.json({ rapidToggleSeconds: n });
    } catch (err) {
      console.error("[agent-report] settings failed:", err);
      res.status(500).json({ error: "Failed to save setting" });
    }
  });
}
