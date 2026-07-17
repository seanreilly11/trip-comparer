import { CATEGORIES } from './categories';
import { categoryTotal, perDayTotal, perPersonTotal, tripTotal } from './calc';
import type { ScalableEntry } from './calc';
import { parseAmount } from './format';
import type { Category, TripWithChildren } from './database.types';

/**
 * The client-side draft of one trip's whole subtree. This is the source of
 * truth while editing (live totals, spec §8 "no calculate button"); every edit
 * also fires a persistence call. Ids are real DB ids — new rows get
 * client-generated UUIDs before their INSERT, so nothing needs remapping.
 * Amount-ish fields stay strings because they're bound to inputs.
 */

export interface DraftEntry {
  id: string;
  stop_id: string | null;
  category: Category;
  /** null = combined line; non-null (even '') = one line of an itemized list (spec §4). */
  label: string | null;
  amount: string;
  per_person: boolean;
  order_index: number;
}

export interface DraftStop {
  id: string;
  city: string;
  nights: string;
  order_index: number;
}

export interface TripDraft {
  name: string;
  type: string;
  days: string;
  travelers: string;
  mode: 'category' | 'route';
  entries: DraftEntry[];
  stops: DraftStop[];
}

export function seedDraft(trip: TripWithChildren): TripDraft {
  return {
    name: trip.name ?? '',
    type: trip.type ?? '',
    days: trip.days != null ? String(trip.days) : '',
    travelers: String(trip.travelers ?? 1),
    mode: trip.mode,
    entries: trip.cost_entries.map((e) => ({
      id: e.id,
      stop_id: e.stop_id,
      category: e.category,
      label: e.label,
      amount: Number(e.amount) !== 0 ? String(e.amount) : '',
      per_person: e.per_person,
      order_index: e.order_index,
    })),
    stops: trip.stops.map((s) => ({
      id: s.id,
      city: s.city ?? '',
      nights: s.nights != null ? String(s.nights) : '',
      order_index: s.order_index,
    })),
  };
}

/** Draft entries as the numeric shape the pure calc functions take. */
export function scalableEntries(draft: TripDraft): ScalableEntry[] {
  return draft.entries.map((e) => ({
    amount: parseAmount(e.amount),
    per_person: e.per_person,
    category: e.category,
    stop_id: e.stop_id,
  }));
}

/** Entries for one (stop_id, category) pairing, in order. */
export function entriesFor(
  draft: TripDraft,
  category: Category,
  stopId: string | null,
): DraftEntry[] {
  return draft.entries
    .filter((e) => e.category === category && e.stop_id === stopId)
    .sort((a, b) => a.order_index - b.order_index);
}

/**
 * Live summary a TripCard reports upward so the stepper, LOWEST badges and
 * the comparison view all recalculate as you type (spec §8).
 */
export interface TripSummary {
  name: string;
  days: number;
  travelers: number;
  total: number;
  perDay: number | null;
  perPerson: number;
  catTotals: Record<Category, number>;
}

export function summarize(draft: TripDraft): TripSummary {
  const entries = scalableEntries(draft);
  const travelers = parseAmount(draft.travelers);
  const days = parseAmount(draft.days);
  const total = tripTotal(entries, travelers);
  const catTotals = {} as Record<Category, number>;
  for (const c of CATEGORIES) {
    catTotals[c.category] = categoryTotal(entries, c.category, travelers);
  }
  return {
    name: draft.name.trim(),
    days,
    travelers,
    total,
    perDay: perDayTotal(total, days),
    perPerson: perPersonTotal(total, travelers),
    catTotals,
  };
}
