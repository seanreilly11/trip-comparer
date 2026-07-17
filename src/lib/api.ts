import { supabase } from './supabase';
import type {
  Category,
  ComparisonWithTrips,
  CostEntryRow,
  Database,
  StopRow,
  TripRow,
  TripWithChildren,
} from './database.types';

type TripUpdate = Database['public']['Tables']['trips']['Update'];
type CostEntryInsert = Database['public']['Tables']['cost_entries']['Insert'];
type CostEntryUpdate = Database['public']['Tables']['cost_entries']['Update'];
type StopInsert = Database['public']['Tables']['stops']['Insert'];
type StopUpdate = Database['public']['Tables']['stops']['Update'];

/**
 * Data-access layer implementing the UI action → DB operation table (spec §12).
 * Every call relies on RLS (`auth.uid()`) to scope rows to the signed-in
 * anonymous user — no `.eq('user_id', …)` filters needed.
 *
 * Row ids are generated client-side (crypto.randomUUID) so the UI's draft
 * state can reference stable, real ids immediately — no temp-id remapping.
 */

export function newId(): string {
  return crypto.randomUUID();
}

// ---------------------------------------------------------------------------
// Comparison
// ---------------------------------------------------------------------------

/**
 * Returns the user's first comparison, creating one on first visit. This pass
 * works with a single comparison; the schema supports several per user
 * (spec §10) — switching UI is a later round.
 */
export async function getOrCreateComparison(userId: string): Promise<string> {
  const { data, error } = await supabase
    .from('comparisons')
    .select('id')
    .order('created_at', { ascending: true })
    .limit(1);
  if (error) throw error;
  if (data && data.length > 0) return data[0].id;

  const { data: created, error: insertError } = await supabase
    .from('comparisons')
    .insert({ user_id: userId, name: 'My comparison' })
    .select('id')
    .single();
  if (insertError) throw insertError;
  return created.id;
}

/** One nested SELECT for the whole comparison (spec §4), sorted client-side. */
export async function fetchComparison(comparisonId: string): Promise<ComparisonWithTrips> {
  const { data, error } = await supabase
    .from('comparisons')
    .select('*, trips(*, stops(*), cost_entries(*))')
    .eq('id', comparisonId)
    .single();
  if (error) throw error;

  const comparison = data as unknown as ComparisonWithTrips;
  comparison.trips.sort((a, b) => a.order_index - b.order_index);
  for (const trip of comparison.trips) {
    trip.stops.sort((a, b) => a.order_index - b.order_index);
    trip.cost_entries.sort((a, b) => a.order_index - b.order_index);
  }
  return comparison;
}

// ---------------------------------------------------------------------------
// Trips
// ---------------------------------------------------------------------------

/** INSERT a new trip at the given order_index (spec §12). */
export async function addTrip(comparisonId: string, orderIndex: number): Promise<TripRow> {
  const { data, error } = await supabase
    .from('trips')
    .insert({
      comparison_id: comparisonId,
      order_index: orderIndex,
      travelers: 1,
      mode: 'category',
    })
    .select('*')
    .single();
  if (error) throw error;
  return data;
}

/** DELETE a trip (cascades to its stops + cost_entries). */
export async function removeTrip(tripId: string): Promise<void> {
  const { error } = await supabase.from('trips').delete().eq('id', tripId);
  if (error) throw error;
}

/** Patch trip fields (name / type / days / travelers / mode / order_index). */
export async function updateTrip(tripId: string, fields: TripUpdate): Promise<void> {
  const { error } = await supabase.from('trips').update(fields).eq('id', tripId);
  if (error) throw error;
}

/**
 * Duplicate a trip's entire tree with fresh ids (spec §12). `source` carries
 * the latest client-side values; `newOrderIndex` is where the copy lands
 * (order bumping of siblings is the caller's job — it owns the trips list).
 */
export interface TripTreeSnapshot {
  name: string | null;
  type: string | null;
  days: number | null;
  travelers: number;
  mode: 'category' | 'route';
  stops: Array<Pick<StopRow, 'id' | 'order_index' | 'city' | 'nights'>>;
  entries: Array<
    Pick<
      CostEntryRow,
      'stop_id' | 'category' | 'label' | 'amount' | 'per_person' | 'order_index'
    >
  >;
}

export async function duplicateTrip(
  comparisonId: string,
  source: TripTreeSnapshot,
  newOrderIndex: number,
): Promise<string> {
  const newTripId = newId();
  const { error: tripError } = await supabase.from('trips').insert({
    id: newTripId,
    comparison_id: comparisonId,
    order_index: newOrderIndex,
    name: source.name ? `${source.name} copy` : null,
    type: source.type,
    days: source.days,
    travelers: source.travelers,
    mode: source.mode,
  });
  if (tripError) throw tripError;

  const stopIdMap = new Map<string, string>();
  if (source.stops.length > 0) {
    const stopRows: StopInsert[] = source.stops.map((s) => {
      const id = newId();
      stopIdMap.set(s.id, id);
      return { id, trip_id: newTripId, order_index: s.order_index, city: s.city, nights: s.nights };
    });
    const { error } = await supabase.from('stops').insert(stopRows);
    if (error) throw error;
  }

  if (source.entries.length > 0) {
    const entryRows: CostEntryInsert[] = source.entries.map((e) => ({
      id: newId(),
      trip_id: newTripId,
      stop_id: e.stop_id ? (stopIdMap.get(e.stop_id) ?? null) : null,
      category: e.category,
      label: e.label,
      amount: e.amount,
      per_person: e.per_person,
      order_index: e.order_index,
    }));
    const { error } = await supabase.from('cost_entries').insert(entryRows);
    if (error) throw error;
  }

  return newTripId;
}

// ---------------------------------------------------------------------------
// Cost entries
// ---------------------------------------------------------------------------

export async function insertEntry(row: CostEntryInsert): Promise<void> {
  const { error } = await supabase.from('cost_entries').insert(row);
  if (error) throw error;
}

export async function updateEntry(id: string, patch: CostEntryUpdate): Promise<void> {
  const { error } = await supabase.from('cost_entries').update(patch).eq('id', id);
  if (error) throw error;
}

export async function deleteEntry(id: string): Promise<void> {
  const { error } = await supabase.from('cost_entries').delete().eq('id', id);
  if (error) throw error;
}

/**
 * Collapse several rows into one survivor (Toggle Combine, spec §12):
 * UPDATE the survivor with the merged values, DELETE the rest.
 */
export async function combineEntries(
  survivorId: string,
  patch: CostEntryUpdate,
  deleteIds: string[],
): Promise<void> {
  const { error } = await supabase.from('cost_entries').update(patch).eq('id', survivorId);
  if (error) throw error;
  if (deleteIds.length > 0) {
    const { error: delError } = await supabase.from('cost_entries').delete().in('id', deleteIds);
    if (delError) throw delError;
  }
}

/**
 * Route mode ON (spec §9/§12): re-point trip-level entries at a stop —
 * everything except 'other', which never gets a stop_id.
 */
export async function repointEntriesToStop(tripId: string, stopId: string | null): Promise<void> {
  const { error } = await supabase
    .from('cost_entries')
    .update({ stop_id: stopId })
    .eq('trip_id', tripId)
    .neq('category', 'other');
  if (error) throw error;
}

// ---------------------------------------------------------------------------
// Stops
// ---------------------------------------------------------------------------

export async function insertStop(row: StopInsert): Promise<void> {
  const { error } = await supabase.from('stops').insert(row);
  if (error) throw error;
}

export async function updateStop(id: string, patch: StopUpdate): Promise<void> {
  const { error } = await supabase.from('stops').update(patch).eq('id', id);
  if (error) throw error;
}

/** DELETE a stop (cascades to its cost_entries). */
export async function deleteStop(id: string): Promise<void> {
  const { error } = await supabase.from('stops').delete().eq('id', id);
  if (error) throw error;
}

export async function deleteStops(ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  const { error } = await supabase.from('stops').delete().in('id', ids);
  if (error) throw error;
}

/** Drag-reorder: UPDATE order_index on the affected stops only (spec §12). */
export async function reorderStops(updates: Array<{ id: string; order_index: number }>): Promise<void> {
  await Promise.all(updates.map((u) => updateStop(u.id, { order_index: u.order_index })));
}

// ---------------------------------------------------------------------------
// Helpers shared with the UI
// ---------------------------------------------------------------------------

/** Pull the combined (stop_id NULL, label NULL) entry for a category. */
export function combinedEntry(trip: TripWithChildren, category: Category) {
  return trip.cost_entries.find(
    (e) => e.category === category && e.stop_id === null && e.label === null,
  );
}
