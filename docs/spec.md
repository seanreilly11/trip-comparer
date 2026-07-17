# Trip Ledger — Build Spec (for Claude Code)

This is a full handoff: product behavior, data model, and the exact mechanics needed to implement it. Everything here reflects decisions already made and tested in a working prototype — this is not a first draft to second-guess, it's a spec to build.

---

## 1. What this is

A web app that lets someone compare several complete, real trip options — full cost breakdowns, side by side — before deciding which one to book.

**It is a decision tool, not a planning tool.** That distinction is load-bearing for every feature decision below. Tools like Wanderlog, Stippl, and TripIt help someone plan and execute _one_ trip they've already chosen (itineraries, maps, day scheduling, bookings). This app does the opposite job: help someone decide _which_ trip to commit to, by comparing several full candidates. Once they've decided, they're expected to leave and use whatever planning tool they like.

**Ruled out on purpose, don't build these even if they seem useful:**

- Maps, geocoding, place lookups
- Day-by-day scheduling / calendar views
- Reservation import, booking, confirmation-email parsing
- Anything that presumes the person has already committed to the trip

Test for any new feature request: _does this only make sense once you've already picked a trip?_ If yes, it's out of scope.

## 2. Target user

Backpackers and small groups planning a trip through 3–5 cities, comparing different **combos or versions of one idea** — "fly into Prague and bus south vs. fly into Vienna and train north," "5 cities in 10 days vs. 3 cities in 14 days" — as often as they're comparing unrelated destinations. This is why **duplicate trip** (clone a trip to tweak one thing) is a core feature, not a nice-to-have.

It must stay equally effortless for the simplest case: one person, one destination, zero itemizing. Nobody should feel like the multi-city machinery is in their way.

No login. No accounts. Low-stakes data (nobody's trip budget needs real authentication) — keep the build correspondingly light. This is a small side project, not an enterprise app; don't over-engineer.

## 3. Tech stack

- **Astro**, with React islands for the interactive parts. The comparator itself (trip cards, comparison view) is a fully interactive React island; the landing page and any content/guide pages ship as static HTML with zero client JS by default. This split matters because SEO is a real priority here (organic search + social link previews from Reddit/forum sharing are the main distribution channel), and Astro's zero-JS-by-default model handles that natively rather than needing prerendering workarounds.
- **TypeScript throughout, strict mode.** The data model is a nested, recursive shape where a couple of fields (`stop_id`, `category`) carry a lot of conceptual weight — worth catching shape mistakes at compile time.
- **Tailwind CSS**
- **Supabase** (`@supabase/supabase-js`) as the only backend — no custom server for v1
- **TanStack Query** for client-side data fetching/caching inside the React island, rather than hand-rolled `useEffect`/`useState` — gives caching and loading/error states for free, fits the debounced-autosave pattern in §10
- **`@dnd-kit/core`** for the Route mode stop reordering — must work on touch, not just mouse, since the target audience is comparing trips on their phones
- **Supabase Anonymous Auth** for identity — `supabase.auth.signInAnonymously()` on first load, no `localStorage` UUID scheme. See §4/§10 for why.
- Deploy target: Vercel

Explicitly not using: Next.js (Astro is the better fit given how content-light the actual app surface is), Redux/Zustand (React state is enough at this scale), a custom Node/Express backend (Supabase + RLS covers it), React Native (responsive web is the right call).

## 4. Data model

Four tables. The core design principle: **every UI toggle is a difference in which rows exist and what two columns say, never a schema change.**

```sql
create table comparisons (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade, -- the anonymous (or later, upgraded) auth user
  share_id uuid unique not null default gen_random_uuid(), -- separate from user_id; used for the join-code share feature (§8)
  name text,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

create table trips (
  id uuid primary key default gen_random_uuid(),
  comparison_id uuid not null references comparisons(id) on delete cascade,
  order_index int not null default 0,
  name text,
  type text,                                -- free-text trip tag, e.g. "beach", "city"
  days int,
  travelers int not null default 1,
  mode text not null default 'category' check (mode in ('category', 'route')),
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

create table stops (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references trips(id) on delete cascade,
  order_index int not null default 0,
  city text,
  nights int,
  created_at timestamptz default now()
);

create table cost_entries (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references trips(id) on delete cascade,
  stop_id uuid references stops(id) on delete cascade,  -- NULL = trip-level; set = belongs to that stop
  category text not null check (category in
    ('flights', 'accommodation', 'food', 'activities', 'transport', 'other')),
  label text,           -- NULL = this is a "combined" line; non-null = one line of an itemized list
  amount numeric not null default 0,
  per_person boolean not null default true,
  order_index int not null default 0,
  created_at timestamptz default now()
);
```

**The one column doing most of the conceptual work: `cost_entries.stop_id`.**

- `NULL` → the entry belongs to the trip as a whole. This is how a trip in `mode = 'category'` stores everything, and it's also how `category = 'other'` is _always_ stored, even in Route mode — "Other" is the one category that never moves into a stop.
- Set to a `stops.id` → the entry belongs to that specific city. Only happens when `trips.mode = 'route'`.

**Combine vs. Itemize is not a stored flag — it's just row count.** A "combined" category has exactly one `cost_entries` row for that `(trip_id/stop_id, category)` pair with `label = NULL`. An "itemized" category has 1+ rows, each with its own `label`. The UI decides how to render based on how many rows exist and whether they're labeled, not from a separate boolean anywhere.

**`per_person` lives on every individual row**, not on the category. This is deliberate — within one itemized "Activities" list, a museum ticket might be `/person` while a private tour booked for the whole group is `total`. Never assume all rows in a category share one scaling.

### Row-Level Security

Identity comes from **Supabase Anonymous Auth**, not a hand-rolled token. Calling `supabase.auth.signInAnonymously()` on first load creates a real `auth.users` row and a signed session — no email, password, or UI needed, but it's a proper enforced identity, not a bare UUID matched client-side. This means RLS can use the standard `auth.uid()` pattern instead of manually filtering by a token column:

```sql
alter table comparisons enable row level security;
alter table trips enable row level security;
alter table stops enable row level security;
alter table cost_entries enable row level security;

-- comparisons: owned directly by the authenticated (anonymous) user
create policy "owner can access their comparisons"
  on comparisons for all
  using (auth.uid() = user_id);

-- trips/stops/cost_entries: filtered by joining up to comparisons.user_id
create policy "owner can access their trips"
  on trips for all
  using (comparison_id in (select id from comparisons where user_id = auth.uid()));

create policy "owner can access their stops"
  on stops for all
  using (trip_id in (
    select t.id from trips t join comparisons c on c.id = t.comparison_id where c.user_id = auth.uid()
  ));

create policy "owner can access their cost entries"
  on cost_entries for all
  using (trip_id in (
    select t.id from trips t join comparisons c on c.id = t.comparison_id where c.user_id = auth.uid()
  ));
```

This is real enforcement, not security-through-obscurity — the anon key alone can't read another user's rows, because the query is evaluated against the signed JWT's `auth.uid()`, not a value the client claims. It also comes with a genuine upgrade path: `supabase.auth.linkIdentity()` can later convert an anonymous user into a permanent one (email, OAuth, whatever) while keeping the same `auth.uid()` — so if cross-device access or real accounts ever become a v2 feature, existing comparisons carry over with no migration needed.

**Enable Anonymous Sign-ins in the Supabase dashboard first** (off by default). Supabase's own docs recommend adding CAPTCHA to the anonymous sign-in call to prevent abuse (someone scripting mass fake sessions) — worth doing before any public launch, not required for local dev.

One limitation to know about, not a regression from the original plan: an anonymous user's session lives in the browser's own storage (handled by the Supabase client, not something to build). If they clear browsing data, sign out, or switch devices/browsers, that identity — and its comparisons — is gone, same as the plain-UUID approach would have been. This project only needs same-device persistence (§10), so that's an acceptable, already-agreed-to limitation, not new.

Fetch a whole comparison in one request, same as before:

```js
const { data } = await supabase
  .from("comparisons")
  .select("*, trips(*, stops(*), cost_entries(*))");
```

No `.eq()` filter needed on the query itself — RLS already scopes every row to the signed-in anonymous user automatically.

The client then regroups each trip's flat `cost_entries` array by `stop_id` (null → trip-level categories, set → that stop's fields) to rebuild the nested shape the UI renders.

## 5. Cost categories

Six categories, always in this order:

| Category (`category` value) | Label shown              | Default `per_person` | Notes                                                                                                                                                   |
| --------------------------- | ------------------------ | -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `flights`                   | Transport between cities | true                 | Covers flights, trains, buses, ferries — any mode between cities                                                                                        |
| `accommodation`             | Stay                     | false                | A room/Airbnb costs the same regardless of headcount by default                                                                                         |
| `food`                      | Food                     | true                 | Has tap-to-fill presets (§7)                                                                                                                            |
| `activities`                | Activities               | true                 |                                                                                                                                                         |
| `transport`                 | Local transport          | false                | Rental car, group taxi, transit pass — usually shared. **In Route mode, this is per-stop**, not trip-level (a metro pass belongs to the city you're in) |
| `other`                     | Other                    | true                 | Visa, insurance, gear. **Always trip-level, even in Route mode** — never assigned a `stop_id`                                                           |

A trip also has a **buffer** — not a stored row, just a UI-level "add X% on top" affordance computed client-side on the scaled subtotal (default suggestion 10%, editable, not persisted as its own entity — if you want it to persist, store it as a `cost_entries` row with `category = 'other'`, `label = 'Buffer'`, rather than adding a new column).

## 6. Calculations (all client-side, from the fetched rows)

For a given trip:

```
scaledAmount(entry) = entry.amount * (entry.per_person ? trip.travelers : 1)
categoryTotal(category) = sum of scaledAmount(entry) for all entries in that category (across stops if Route mode)
tripTotal = sum of categoryTotal(category) for all 6 categories
perDayTotal = tripTotal / trip.days   (show "—" if days is 0 or blank)
perPersonTotal = tripTotal / max(1, trip.travelers)
stopSubtotal(stop) = sum of scaledAmount(entry) for entries where stop_id = stop.id
```

Treat `travelers` as `max(1, travelers || 1)` everywhere — never divide by zero, never let a blank traveler count zero out a trip.

For the comparison view across trips: cheapest trip = `min(tripTotal)` among trips with a non-empty name. Bar chart scales bars against the max total among displayed trips.

## 7. Ballpark presets (Europe, backpacker-tier)

Quick-fill chips shown on **Accommodation** and **Food** categories only, in both By-category and Route modes. These insert a value into the amount field — they don't create a new mechanism, just prefill.

| Category      | Preset label                    | Rate (EUR) | Applied as                                |
| ------------- | ------------------------------- | ---------- | ----------------------------------------- |
| Accommodation | Eastern Europe / Balkans hostel | 15         | `rate × nights`, sets `per_person = true` |
| Accommodation | Southern Europe hostel          | 25         | same                                      |
| Accommodation | Western Europe hostel           | 35         | same                                      |
| Food          | Mostly self-cooked              | 15         | `rate × nights`, sets `per_person = true` |
| Food          | Mix of cooking + eating out     | 30         | same                                      |
| Food          | Eating out most meals           | 50         | same                                      |

`nights` = the trip's `days` field in By-category mode, or that specific stop's `nights` field in Route mode. These are explicitly rough starting points for someone without real quotes yet, not live pricing — label them as such in the UI.

## 8. Feature list

### Must have (v1)

- **Trip CRUD**: add, remove, reorder trips within a comparison (2–5 trips; soft cap, not a hard limit)
- **Duplicate trip**: clone a trip's entire tree (all its `stops` and `cost_entries`, fresh ids) so someone can tweak one thing and compare the variant. This is core — build it, don't defer it.
- **Trip basics**: name, type tag, days, travelers
- **6 cost categories** per §5, each independently combinable/itemizable per §4
- **Per-row `/person` ↔ `total` toggle**, defaulting per §5 but always switchable
- **Route mode toggle** per trip (§9)
- **Live totals**: trip total, per-day, per-person, updating as fields change — no "calculate" button
- **Comparison view**: bar chart of totals + full category-by-category breakdown table, cheapest trip flagged
- **Works with no login** — identity is Supabase Anonymous Auth; no signup form or credentials ever shown to the person

### Should have (v1.1)

- CSV or plain-text export of a comparison (trip names, category breakdown, totals) — cheapest possible sharing mechanism, no backend needed beyond what's already there
- Join-code sharing (§8 below)

### Could have (v2, don't build unless asked)

- Multi-currency with conversion
- Named cost-splitting between specific people (beyond simple per-person math)
- Full shareable public URL (`/c/<share_id>`) with its own page — the join-code approach (below) is the v1-appropriate version of this
- "Search flights/hotels for this destination" affiliate links

### Won't have (v1)

- Maps, place lookups, day-by-day scheduling, reservation import (see §1)
- Login/accounts
- Live pricing APIs

## 9. Route mode

A per-trip toggle (`trips.mode`) between:

- **`category`** (default): the 6 categories render as flat lists, each independently combined/itemized. This is what every new trip starts as.
- **`route`**: Transport, Stay, Food, Activities, and **Local transport** (5 of the 6 categories) render grouped into **stop cards** instead — one card per city, each with those 5 fields plus city name and nights. Stops are drag-to-reorder (`order_index`). **Other** stays as a normal trip-level row underneath the stop list regardless of mode.

**Switching mode migrates data, it doesn't discard it:**

- Turning Route mode **on**: create one `stops` row (or two, to hint at "next stop"), and re-point the existing trip-level entries for flights/accommodation/food/activities/transport at that stop (`UPDATE cost_entries SET stop_id = <new stop id> WHERE trip_id = ... AND category != 'other'`). Entries with `category = 'other'` are left alone.
- Turning Route mode **off**: sum all entries per category across all stops back into a single combined row per category (`stop_id = NULL`), then delete the `stops` rows.

Route mode is a convenience for people who think in terms of a sequence of cities — it is explicitly **not** a differentiating feature (drag-and-drop itineraries are commodity elsewhere) and shouldn't be marketed as one. Don't invest further in it beyond what's specified here (no map view, no per-stop notes field, etc.) unless separately asked.

## 10. Persistence & sharing

**Identity:** on first load, call `supabase.auth.signInAnonymously()` if there's no existing session; the Supabase client handles storing and refreshing that session itself — nothing to hand-roll. `auth.uid()` is the identity used everywhere (§4); never shown to the person, never treated as something they manage.

**Autosave:** debounce writes (~500–800ms after the last edit) rather than saving on every keystroke. Show a small unobtrusive "saving… / saved" indicator.

**Multiple comparisons per user:** the schema already supports this (`comparisons.user_id` isn't unique) — one anonymous user can own several named comparisons ("Europe backup plan," "SE Asia v2"). Give the person a lightweight way to see and switch between their saved comparisons; don't restrict them to exactly one.

**Join-code sharing (v1.1):** use `comparisons.share_id` (already in the schema, distinct from `user_id`/`auth.uid()` on purpose) to let someone open a _copy_ of another person's comparison via a short human-readable code — not a live shared/co-edited document, to sidestep concurrent-edit conflicts entirely. Flow: person A shares their `share_id` (rendered as a short code, not the raw UUID); person B enters it; the app fetches that comparison read-only via `share_id` (this one query needs a narrowly-scoped RLS policy or a security-definer function, since it's an intentional exception to "only your own rows" — read-only, by `share_id` only, no write access) and offers "duplicate into my own comparisons" (same duplicate mechanism as duplicating a trip, one level up, but INSERTing under the viewer's own `auth.uid()`). Keeping `share_id` separate from the user's identity means sharing one comparison never exposes someone's other saved comparisons.

**Explicitly not building:** real accounts, live co-editing/collaboration, a public gallery of comparisons. All out of scope for v1. (Real accounts, if ever wanted, are a `linkIdentity()` call away — see §4 — not a rebuild.)

## 11. Edge cases to handle

- `days` is 0 or blank → per-day figure shows "—", not a division error
- `travelers` is 0 or blank → treat as 1 everywhere (both the `/person` multiplier and the per-person divisor)
- A category has zero `cost_entries` rows → render the combined lump-sum input state (empty), not a broken itemized list
- Only one trip has a name filled in → hide the comparison section entirely, show a prompt to add a second trip, rather than rendering a comparison table with one column
- Trip lengths differ a lot between compared trips (weekend vs. 3-week) → surface per-day as prominently as total, so people don't just eyeball raw totals and get misled
- Deleting a trip that's mid-drag in Route mode, or deleting the last stop in Route mode → don't allow zero stops in Route mode; switching to zero stops should behave like turning Route mode off

## 12. UI action → DB operation reference

| Person does                     | What happens                                                                                                                                        |
| ------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| Add a trip                      | INSERT into `trips`, next `order_index`                                                                                                             |
| Duplicate a trip                | INSERT 1 `trips` row + copy its `stops` + copy its `cost_entries`, fresh ids throughout                                                             |
| Remove a trip                   | DELETE the `trips` row (cascades to its `stops` and `cost_entries`)                                                                                 |
| Toggle Itemize on a category    | INSERT one more `cost_entries` row for that category/stop pairing; existing amount becomes the first labeled line                                   |
| Toggle Combine                  | SUM the rows for that category/stop pairing into one row, DELETE the rest                                                                           |
| Switch a trip to Route mode     | INSERT stop(s); UPDATE existing trip-level entries to set `stop_id` (except `category = 'other'`)                                                   |
| Switch back to By-category      | UPDATE those entries' `stop_id` back to null; DELETE the `stops` rows                                                                               |
| Drag-reorder stops              | UPDATE `order_index` on the affected `stops` rows only                                                                                              |
| Flip a `/person` ↔ `total` pill | UPDATE `per_person` on that one row                                                                                                                 |
| Apply a ballpark preset         | UPDATE (or INSERT if none exists) that category's amount, set `per_person = true`                                                                   |
| Load a comparison               | One nested SELECT (§4), reassembled client-side                                                                                                     |
| Generate a share code           | Nothing new — `share_id` already exists on the row; just surface it                                                                                 |
| Open a shared comparison        | SELECT by `share_id` (read-only render, via the narrow exception policy); "duplicate" action does an INSERT copy into the viewer's own `auth.uid()` |

## 13. Suggested build order

1. Supabase schema + RLS as specified above
2. Client identity (Supabase Anonymous Auth sign-in) + basic Supabase client wiring
3. Trip CRUD + trip basics fields, single comparison, By-category mode only, combined-only (no itemize yet) — get the full save/load loop working end to end first
4. Itemize/Combine mechanism per category
5. Per-person/total toggle per row
6. Comparison view: totals, bar chart, breakdown table
7. Route mode + stop drag-reordering
8. Ballpark presets
9. Duplicate trip
10. Autosave debounce + save-state indicator
11. Export / join-code sharing

Steps 1–6 constitute a usable v1 on their own — everything after is additive.
