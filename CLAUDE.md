# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

Trip Ledger: a decision tool for comparing the full cost of several trip options side by side — not a trip planner. **`docs/spec.md` is the product authority; read it before feature work.** Its §1 test for any new feature: if it only makes sense once you've already picked a trip (maps, day scheduling, booking), it's out of scope. §8 lists what's deliberately deferred.

## Commands

- `npm run dev` — dev server at `localhost:4321`, runs as a background daemon (`npx astro dev stop|status|logs`).
- `npx astro check` — typecheck. `typescript` is pinned to 5.x; TS 7's native compiler breaks `astro check`.
- `npm run build` — static production build to `dist/`.
- No test runner is configured yet. `src/lib/calc.ts` is kept pure/React-free specifically so it can be unit-tested when one lands.
- **After installing any dependency, restart the dev daemon** — a stale daemon serves `504 (Outdated Optimize Dep)`.
- Ask before adding dependencies not already in package.json (project convention).

## Environment / backend

- Copy `.env.example` → `.env` (gitignored): `PUBLIC_SUPABASE_URL`, `PUBLIC_SUPABASE_ANON_KEY`.
- Supabase is the only backend (no custom server). Live project ref: `gzayqkwmjchwdvzcjlox` (managed via the `supabase-gmail` MCP server, which usually runs `--read-only` — DDL/writes fail until that flag is removed by the user).
- Identity is **Supabase Anonymous Auth** (`src/lib/auth.ts`): `signInAnonymously()` on first load, no login UI ever. RLS enforces ownership via `auth.uid()`. "Anonymous Sign-ins" must be enabled in the Supabase dashboard (manual toggle; no MCP tool can do it).
- Migrations live in `supabase/migrations/`. `src/lib/database.types.ts` is **hand-written** to match the SQL — change them together.

## Architecture

Astro static site + one React island:

- `src/pages/index.astro` (landing) ships **zero client JS** — SEO/link previews are the distribution channel; keep it that way. `src/pages/app.astro` mounts the comparator island (`client:load`).
- Island composition: `App` (TanStack Query + SaveStatusProvider) → `Comparator` (focus/overview flow, stepper, cross-trip figures) → `TripCard` per trip → `CategorySection` / `RouteStops` / `ComparisonView`. Astro components at top level, React under `src/components/react/`.

### Data-model invariants (spec §4 — everything depends on these)

- `cost_entries.stop_id`: NULL = trip-level; set = belongs to that stop (Route mode). `category = 'other'` **never** gets a `stop_id`.
- Combined vs itemized is **not a stored flag**: combined = one row with `label IS NULL`; itemized = labeled rows. The UI derives mode from row shape (`isItemized` in `CategorySection`).
- `per_person` lives on every individual row; per-category defaults are in `src/lib/categories.ts` (§5).
- Every UI toggle is a difference in which rows exist / what two columns say — never a schema change.

### Editing/persistence model (the part that needs multi-file reading)

- Each `TripCard` seeds a client-side **draft** (`src/lib/draft.ts`) from the fetched row once, keyed by trip id. The draft is the source of truth while editing: totals recalculate on every keystroke via pure functions in `src/lib/calc.ts`; each edit also fires the matching DB op from spec §12 (`src/lib/api.ts`).
- Row ids are **client-generated UUIDs** (`api.newId()`), so new draft rows never wait on an INSERT round-trip. Per-row promise chains in `TripCard` (`chain()`) serialize INSERT → UPDATE → DELETE for the same row; `persistEntry`/`persistStop` read the draft ref at fire time and decide insert-vs-update from the `persistedEntries`/`persistedStops` sets.
- Field edits are debounced ~600ms (`useDebouncedActions`, flush on blur); structural ops (itemize/combine, route toggle, add/remove) persist immediately. All persistence is wrapped in `track()` from `saveStatus.tsx`, which drives the header saving/saved indicator.
- Live cross-trip data flows **up**: cards report `TripSummary` via `onSummary`; `Comparator` uses the summaries map for the stepper totals, LOWEST badge, and `ComparisonView`. All cards stay mounted — focus mode hides inactive ones with `display:none` on a wrapper. **Don't unmount cards to hide them**; drafts and pending saves live inside.
- Refetch after invalidation does not re-seed drafts (state persists across re-renders); page reload is what re-seeds from the DB.

### Route mode (spec §9)

Toggling migrates data, never discards it: route-on combines each non-'other' category into one row and re-points it at the new stop; route-off merges per category across stops back to trip level, **then** deletes stops (order matters — stop deletion cascades to entries). Removing the last stop behaves like turning route mode off. Stop reordering uses `@dnd-kit/core` only (no sortable package) with touch sensors.

## Design

Visual language comes from the Claude Design project "Trip Ledger Design Brief" (`Trip Ledger.dc.html`): paper/ledger neo-brutalism, Anton + Space Mono, hard edges, accent `#e2402b`. Theme tokens are CSS variables in `src/styles/global.css`; shared style helpers in `src/components/react/ui.ts`.

- Focus cue conventions: bare inputs get an accent underline via `input:focus`; boxed fields carry `className="tl-box"` on the wrapper and show an inset ring on `:focus-within`.
- Card tilt from the original design was **removed on purpose** — rotated cards re-rasterize with blurry text when focus styles repaint. Don't reintroduce `transform: rotate` on text-bearing containers.

## Verifying changes

`.claude/skills/verify/SKILL.md` has the working browser-drive recipe (puppeteer gotchas: `textContent` not `innerText` for CSS-uppercased text, `offsetParent` for visibility, Ctrl+A-replace for controlled inputs, and cleanup of the anon users each run creates).
