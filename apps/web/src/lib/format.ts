// Formatters are created once, at module level (docs/design.md, "Numbers").

export const MISSING = '—';
const MINUS = '−'; // U+2212

const price = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const decimal = new Intl.NumberFormat('en-US', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
  signDisplay: 'never',
  useGrouping: true,
});

const count = new Intl.NumberFormat('en-US');

export type Direction = 'up' | 'down' | 'flat';

function isNumber(value: number | null | undefined): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

/** A value that shows as 0.00 is flat, whatever its sign. */
function roundsToZero(value: number): boolean {
  return Math.round(Math.abs(value) * 100) === 0;
}

export function formatPrice(value: number | null | undefined): string {
  return isNumber(value) ? price.format(value) : MISSING;
}

function signed(value: number | null | undefined, suffix: string): string {
  if (!isNumber(value)) return MISSING;
  const text = `${decimal.format(Math.abs(value))}${suffix}`;
  if (roundsToZero(value)) return text;
  return `${value > 0 ? '+' : MINUS}${text}`;
}

/** `+1.24`, `−2.13`, `0.00`. */
export function formatChange(value: number | null | undefined): string {
  return signed(value, '');
}

/** `+0.54%`, `−1.29%`, `0.00%`. */
export function formatChangePercent(value: number | null | undefined): string {
  return signed(value, '%');
}

export function formatCount(value: number): string {
  return count.format(value);
}

/** Up, down or flat, from a change value. A missing value is flat. */
export function direction(change: number | null | undefined): Direction {
  if (!isNumber(change) || roundsToZero(change)) return 'flat';
  return change > 0 ? 'up' : 'down';
}

const compactVolume = new Intl.NumberFormat('en-US', {
  notation: 'compact',
  maximumSignificantDigits: 3,
});

const compactCap = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
  notation: 'compact',
  maximumSignificantDigits: 3,
});

const rangePrice = new Intl.NumberFormat('en-US', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

/** Shares, compact with 3 significant digits: `12.4M`, `850K`, `1.21B`, `640`. */
export function formatVolume(value: number | null | undefined): string {
  return isNumber(value) && value >= 0 ? compactVolume.format(value) : MISSING;
}

/** Dollars, compact with 3 significant digits: `$3.48T`, `$675B`, `$850M`. */
export function formatMarketCap(value: number | null | undefined): string {
  return isNumber(value) && value > 0 ? compactCap.format(value) : MISSING;
}

/** A price without the currency sign, 2 decimals: `229.12`. */
export function formatRangePrice(value: number | null | undefined): string {
  return isNumber(value) ? rangePrice.format(value) : MISSING;
}

/** A whole percent: `54`. */
export function formatWholePercent(value: number): string {
  return String(Math.round(value));
}
