---
name: Agent analytics design decisions
description: User-approved rules for the agent performance reports (status model, retention, roster, access) and Spoke payload facts behind them.
---

- Status model: availability.status is available / busy / offline; ringing counts as Available. Every finer state is a reason `statusReason {code,label}`. On a call = busy + code `busyOnACall` (+ callId). Wrap-up and customer reasons are Busy reasons; offline has reasons too (`offlineHours` "After hours").
- Only `user.availability.updated` feeds status time; `team.availability.updated` is used only for the per-day team roster (its teamMembers list is complete).
- Store user.id + displayName (accepted risk). One global timeline per agent; teams only filter who is shown.
- Retention: change log 30 days, daily summaries 1 year. No backfill. No CSV export.
- Reasons catalogue auto-collected from events + admin list (rename, hide, mark System/Agent). There is no "admin changed status" trigger; user did not recognise it.
- Report lives under sub-wallboards and also under a single team (opened from the team wallboard, team filter hidden; same handlers, team = one-team scope), always requires login; any logged-in user may view. No team-lead role. Spoke API deliberately not used (optional later).
- Status reason administration is one list per company, admin-only, on the Admin page under each customer — never inside a team/sub-wallboard report. **Why:** user said the list is company-wide and only admins may manage it.
- Spoke docs: events are not ordered and retried up to 24h — order by statusAt, dedupe by event id, recompute late days.

**Why:** agreed with the user while planning the reports, after the mockup.
**How to apply:** follow these when building recording or report pages; the mockup in mockups/agent-analytics shows them.

Build-time lessons:
- Session cookie is Secure, so dev-login over plain http://localhost never sticks. Use https://$REPLIT_DEV_DOMAIN for curl, and screenshot the report via an externalUrl to `/api/auth/dev-login?returnTo=<url-encoded report path>`.
- Dev DB has no agent roster/log data by default; for quick checks insert roster + agent_status_log rows with a `zz-test-` user prefix and delete them afterwards.
- Sample data: posting user/team availability webhooks with past statusAt to /webhook/:customerId works; roster rows for past days must be inserted directly (team events only write today's roster).
- Ringing is a System-set status (phone offering a call), not an Agent choice.
- Rapid toggle rule (user-approved): Available/ringing → one or more agent-set Busy/Offline rows → Available within the window, timed from leaving Available; any system-set step disqualifies. Past days in the log window are recomputed when the rule changes.

Per-user sentiment (team/group strip + report columns):
- A call's sentiment is credited to its handler: live call agentId, else the agent's busy status row carrying that callId, else the saved ticker row's agentId. Unanswered (missed) calls are never credited. One row per call, so retries count once.
- Board strip counts the users on the board's teams today (roster + live team state), deduped; intentionally includes calls they took via other teams. Board totals use the wallboard view gate, not the login-only report gate.
- Testing tip: `pkill -f <pattern>` inside ShellExec also kills the calling shell when the pattern appears in the command; kill by `pgrep -f ... | xargs kill` in a separate call.

Per-user Enlighten links:
- User emails come only from team.availability.updated member lists (stored on the daily roster); the Spoke API is deliberately not used. Users with no known email get plain, non-clickable counts — never a company-wide fallback link.
- Report links use Enlighten's `custom:FROM:TO` range for anything but today (not its presets) so dates match the report exactly. **Why:** user-specified; Enlighten presets may use different week starts/day boundaries.
