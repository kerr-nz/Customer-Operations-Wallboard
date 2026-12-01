---
name: Dev server stale after task merges
description: Why new API routes can return the HTML page in dev after a task merge.
---
The dev workflow runs `tsx server/index.ts` without watch, so merged server changes don't load until the "Start application" workflow restarts. Vite hot-updates the client, so the new UI calls API routes the old server lacks; those fall through to Vite's catch-all and return 200 text/html, which the client treats as an error.

**Why:** caused "Couldn't load your boards" on My boards on 2026-12-01.
**How to apply:** if an /api route returns HTML in dev, check the server process start time and restart the workflow before debugging code.
