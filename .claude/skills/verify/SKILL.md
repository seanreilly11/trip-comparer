---
name: verify
description: Build/launch/drive recipe for verifying trip-comparer changes end to end in a real browser
---

# Verifying trip-comparer

## Build / launch

- Typecheck: `npx astro check` (needs the pinned `typescript@^5` devDep — TS 7 breaks the checker).
- Dev server: `npm run dev` — Astro 7 daemonizes it (`npx astro dev status|stop|logs`). Serves at `http://localhost:4321`.
- **Gotcha:** a long-running dev daemon serves `504 (Outdated Optimize Dep)` after new deps are installed — restart it (`npx astro dev stop`, then `npm run dev`) before driving the app.

## Surface

- `/` is static zero-JS; the app is the React island at `/app`.
- Data layer is Supabase (project ref `gzayqkwmjchwdvzcjlox`, gmail account MCP). Anonymous auth: every fresh browser profile creates a new `auth.users` row + `comparisons` row on load.

## Drive

Puppeteer works (install in the session scratchpad, not the repo). Chrome may need `npx puppeteer browsers install chrome` and a generous `timeout` in `launch()` on first run (Defender scan).

Gotchas that produced false failures before:

- Headers/labels are CSS-uppercased — assert against `textContent`, never `innerText`.
- Focus mode hides inactive trip cards with `display:none` on a **wrapper** div — filter candidate elements by `el.offsetParent !== null`, CSS `:not([style…])` on the input won't work.
- React controlled inputs: replace values with click + Ctrl+A + Backspace + type; triple-click select is flaky.
- Autosave debounce is 600ms — `sleep ~1s` before reload/assertions that depend on persisted state.
- Stop drag-reorder: drag the `span[title="Drag to reorder"]` handle with `page.mouse` moves in steps (dnd-kit PointerSensor, 4px activation distance).

## Flows worth driving

add trip → basics → combined amounts (defaults: flights/food/activities/other = /pers, stay/local = total) → per-row pill flips → itemize/+ line item/combine (value must be preserved) → preset chips (rate × days, sets /pers) → Route toggle both ways (total must not change) → add stop + drag reorder → duplicate → Review all (chart + table + LOWEST) → reload (everything persists).

## Cleanup

Each puppeteer run leaves an anon user + data. Log the user id from localStorage (`*-auth-token` key) during the run, then delete via SQL (`delete from auth.users where id in (…)` — cascades everything). Never delete unattributed users; one of them is the developer's own browser session.
