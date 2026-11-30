---
name: Git push auth to GitHub
description: Fixes for Git pane sync failures (LFS lock verify, 403 permission denied) on this repl.
---
- "You must have push access to verify locks" = git-lfs lock check; repo tracks no LFS files, so lfs.locksverify=false was set in local git config.
- 403 "Permission to ... denied to kerr-nz" persisted despite the "Replit Signin" GitHub app having write access. Fixed (2026-11-30) by the user revoking all Replit apps on GitHub, then reconnecting via Git pane → Settings → GitHub "Log in" (github-source-control connection), leaving GitHub (App) disconnected.

**Why:** the push path uses the source-control GitHub connection; the GitHub (App) connection with limited repo access caused 403s.
**How to apply:** for future push 403s, have the user reconnect the GitHub row in Git pane settings first.
