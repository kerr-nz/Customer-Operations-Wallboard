---
name: Signed-in click-through browser tests
description: How to script real clicks (incl. Radix Select dropdowns) in a signed-in session when the Screenshot tool can't interact.
---

Spawn `chromium --headless=new --no-sandbox --remote-debugging-port=9333 --user-data-dir=/tmp/x about:blank`, fetch `http://127.0.0.1:9333/json`, and drive the page over CDP with the repo's `node_modules/ws` (Node 20 has no global WebSocket). Navigate to `/api/auth/dev-login?email=...&role=viewer&returnTo=/path` first; the cookie persists in that profile.

- Plain `el.click()` via Runtime.evaluate works for links/buttons, but Radix `Select` triggers/options need real pointer events: `Input.dispatchMouseEvent` mouseMoved/Pressed/Released at the element's bounding-box centre.
- Controlled React inputs: set value via the HTMLInputElement prototype setter, then dispatch an `input` event.
- Anonymous allowlisted view: use a fresh profile dir and temporarily set the customer's `ip_allowlist` to `{0.0.0.0/1,128.0.0.0/1}` (the global wallboard and its allowlist are gone; `/` always needs login); restore to `{}` afterwards.
- Run chromium as a background ShellExec task (it dies with a normal shell call). To test "survives browser restart", close it with CDP `Browser.close` (via /json/version ws) — killing the process loses recently set cookies before they are flushed to disk.
- A freshly inserted test customer has its live state wiped by the first-day reset; seed webhooks after the first page load.
- Feed rows need calls: POST `/api/customers/<id>/demo/simulate` with an admin cookie.

**Why:** task specs often require "reach X by clicking only"; the Screenshot tool can't click or keep a session.
**How to apply:** any UI verification needing navigation, dropdowns, or pin toggles while signed in.
