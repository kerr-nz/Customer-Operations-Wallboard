---
name: Dependency audit status
description: Which npm audit findings remain and why they were not fixed in place
---
- The Zod memory-exhaustion advisory is fixed only in zod >=4.6.6; Zod 3 has no patched release. Clearing it requires a Zod 4 migration (zod, zod-validation-error, drizzle-zod, @hookform/resolvers, every schema).
  **Why:** a major-version bump was out of scope for the in-major audit cleanup.
- @tailwindcss/typography pins postcss-selector-parser to an exact old 6.0.x version; an npm `overrides` entry forces 6.1.6.
  **How to apply:** remove that override if a future typography release drops the exact pin.
- drizzle-orm was moved from 0.39 to 0.45 for a SQL-injection fix. The type-check error count and runtime DB queries did not change.
