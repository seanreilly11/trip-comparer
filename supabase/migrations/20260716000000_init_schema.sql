-- Trip Ledger — initial schema (spec §4).
-- Four tables. Core principle: every UI toggle is a difference in which rows
-- exist and what two columns say, never a schema change.

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

create table comparisons (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade, -- the anonymous (or later, upgraded) auth user
  share_id uuid unique not null default gen_random_uuid(),           -- separate from user_id; used for the join-code share feature (§8)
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

-- Foreign-key indexes (keeps RLS join subqueries and cascades efficient).
create index trips_comparison_id_idx on trips (comparison_id);
create index stops_trip_id_idx on stops (trip_id);
create index cost_entries_trip_id_idx on cost_entries (trip_id);
create index cost_entries_stop_id_idx on cost_entries (stop_id);

-- ---------------------------------------------------------------------------
-- Row-Level Security (spec §4)
-- Identity is Supabase Anonymous Auth -> auth.uid(); no hand-rolled token.
-- ---------------------------------------------------------------------------

alter table comparisons enable row level security;
alter table trips enable row level security;
alter table stops enable row level security;
alter table cost_entries enable row level security;

-- comparisons: owned directly by the authenticated (anonymous) user.
create policy "owner can access their comparisons"
  on comparisons for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- trips/stops/cost_entries: filtered by joining up to comparisons.user_id.
create policy "owner can access their trips"
  on trips for all
  using (comparison_id in (select id from comparisons where user_id = auth.uid()))
  with check (comparison_id in (select id from comparisons where user_id = auth.uid()));

create policy "owner can access their stops"
  on stops for all
  using (trip_id in (
    select t.id from trips t join comparisons c on c.id = t.comparison_id where c.user_id = auth.uid()
  ))
  with check (trip_id in (
    select t.id from trips t join comparisons c on c.id = t.comparison_id where c.user_id = auth.uid()
  ));

create policy "owner can access their cost entries"
  on cost_entries for all
  using (trip_id in (
    select t.id from trips t join comparisons c on c.id = t.comparison_id where c.user_id = auth.uid()
  ))
  with check (trip_id in (
    select t.id from trips t join comparisons c on c.id = t.comparison_id where c.user_id = auth.uid()
  ));
