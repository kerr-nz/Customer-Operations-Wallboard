---
name: Busy reason payload fields
description: Phone-system custom busy reasons — which availability fields are trusted and which field names were guessed.
---
The phone system's `availabilitySummary` (e.g. "Busy • Gone Fishing • Until 3:20pm") is the authoritative busy label; every availability webhook replaces the whole availability object (no transition tracking on our side).

No sample payload with a custom reason was available, so the reason/end-time field names are parsed tolerantly: `statusReason` as `{code,label}` object or string, and the end time from any of busyUntil / notAvailableUntil / statusUntil / statusEndsAt / untilTimestamp / endsAt etc. (ms, seconds or ISO).

**Why:** the exact field names weren't documented when the feature was built.
**How to apply:** when a real payload with a custom reason shows up, confirm the actual end-time field name and tighten the parser; the client rewrites the "Until …" part in the viewer's time zone only when an end time is parsed.
