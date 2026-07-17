import type { Category } from './database.types';

/**
 * Pure calculation helpers (spec §6). Deliberately kept free of any React or
 * Supabase dependency so they can be unit-tested in isolation — they carry the
 * real edge cases (zero travelers, zero/blank days, empty categories).
 *
 * Inputs are minimal structural shapes rather than full DB rows so tests can
 * construct them cheaply.
 */

export interface ScalableEntry {
  amount: number;
  per_person: boolean;
  category: Category;
  stop_id?: string | null;
}

/** Never divide by zero or let a blank traveler count zero out a trip (spec §6/§11). */
export function effectiveTravelers(travelers: number | null | undefined): number {
  return Math.max(1, travelers || 1);
}

/** amount × (per_person ? travelers : 1), with travelers floored at 1. */
export function scaledAmount(entry: ScalableEntry, travelers: number | null | undefined): number {
  return entry.amount * (entry.per_person ? effectiveTravelers(travelers) : 1);
}

/** Sum of scaled amounts for one category (across stops, if any). */
export function categoryTotal(
  entries: readonly ScalableEntry[],
  category: Category,
  travelers: number | null | undefined,
): number {
  return entries
    .filter((e) => e.category === category)
    .reduce((sum, e) => sum + scaledAmount(e, travelers), 0);
}

/** Sum of scaled amounts across every entry in the trip. */
export function tripTotal(
  entries: readonly ScalableEntry[],
  travelers: number | null | undefined,
): number {
  return entries.reduce((sum, e) => sum + scaledAmount(e, travelers), 0);
}

/** Per-day figure, or null when days is 0/blank so the UI can show "—" (spec §11). */
export function perDayTotal(total: number, days: number | null | undefined): number | null {
  if (!days || days <= 0) return null;
  return total / days;
}

/** Per-person figure, dividing by at least 1 traveler. */
export function perPersonTotal(total: number, travelers: number | null | undefined): number {
  return total / effectiveTravelers(travelers);
}

/** Subtotal for one stop (Route mode); sums entries whose stop_id matches. */
export function stopSubtotal(
  entries: readonly ScalableEntry[],
  stopId: string,
  travelers: number | null | undefined,
): number {
  return entries
    .filter((e) => e.stop_id === stopId)
    .reduce((sum, e) => sum + scaledAmount(e, travelers), 0);
}
