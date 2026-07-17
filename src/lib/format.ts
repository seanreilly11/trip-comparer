/** Default display currency. Multi-currency is a v2 concern (spec §8). */
export const CURRENCY = '€';

/** Money formatting used everywhere: symbol + rounded, grouped integer. */
export function formatMoney(amount: number, currency: string = CURRENCY): string {
  return currency + Math.round(amount).toLocaleString('en-US');
}

/** Parse a free-text amount field into a number; blanks / junk become 0. */
export function parseAmount(value: string): number {
  const n = parseFloat(value);
  return Number.isFinite(n) ? n : 0;
}
