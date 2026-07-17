import type { Category } from './database.types';

export interface CategoryConfig {
  category: Category;
  /** Label shown in the UI (spec §5). */
  label: string;
  /** Short label used inside Route-mode stop cards. */
  short: string;
  /** Default `per_person` for a fresh combined row in this category (spec §5). */
  defaultPerPerson: boolean;
}

/** The six categories, always in this fixed order (spec §5). */
export const CATEGORIES: readonly CategoryConfig[] = [
  { category: 'flights', label: 'Transport between cities', short: 'Transport', defaultPerPerson: true },
  { category: 'accommodation', label: 'Stay', short: 'Stay', defaultPerPerson: false },
  { category: 'food', label: 'Food', short: 'Food', defaultPerPerson: true },
  { category: 'activities', label: 'Activities', short: 'Activities', defaultPerPerson: true },
  { category: 'transport', label: 'Local transport', short: 'Local', defaultPerPerson: false },
  { category: 'other', label: 'Other', short: 'Other', defaultPerPerson: true },
] as const;

/**
 * The 5 categories that move into stop cards in Route mode (spec §9).
 * 'other' always stays trip-level, even in Route mode.
 */
export const ROUTE_STOP_CATEGORIES: readonly Category[] = [
  'flights',
  'accommodation',
  'food',
  'activities',
  'transport',
] as const;

const BY_CATEGORY = new Map(CATEGORIES.map((c) => [c.category, c]));

export function categoryConfig(category: Category): CategoryConfig {
  const config = BY_CATEGORY.get(category);
  if (!config) throw new Error(`Unknown category: ${category}`);
  return config;
}

/**
 * Ballpark presets (spec §7): Europe, backpacker-tier. Quick-fill chips shown
 * on Accommodation and Food only, in both By-category and Route modes.
 * Applied as `rate × nights`, sets per_person = true. Explicitly rough
 * starting points, not live pricing.
 */
export interface Preset {
  label: string;
  /** EUR per night/day. */
  rate: number;
}

export const PRESETS: Partial<Record<Category, readonly Preset[]>> = {
  accommodation: [
    { label: 'Eastern Europe / Balkans hostel · €15/night', rate: 15 },
    { label: 'Southern Europe hostel · €25/night', rate: 25 },
    { label: 'Western Europe hostel · €35/night', rate: 35 },
  ],
  food: [
    { label: 'Mostly self-cooked · €15/day', rate: 15 },
    { label: 'Mix of cooking + eating out · €30/day', rate: 30 },
    { label: 'Eating out most meals · €50/day', rate: 50 },
  ],
};
