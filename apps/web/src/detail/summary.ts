import { formatChangePercent, formatPrice } from '@/lib/format.ts';
import type { HistoryPoint, Range } from '@/market/protocol/history.ts';

export const RANGE_WORDS: Record<Range, string> = {
  '1D': 'day',
  '1W': 'week',
  '1M': 'month',
  '1Y': 'year',
};

/**
 * The chart's text alternative, from the loaded points only (never from live prices):
 * "{Company} over the past week: from $A to $B, up $C (+D%). Low $E, high $F."
 */
export function summarize(name: string, range: Range, points: readonly HistoryPoint[]): string {
  const first = points[0];
  const last = points.at(-1);
  const head = `${name} over the past ${RANGE_WORDS[range]}`;
  if (!first || !last) return `${head}: no prices.`;
  let low = first.price;
  let high = first.price;
  for (const point of points) {
    if (point.price < low) low = point.price;
    if (point.price > high) high = point.price;
  }
  const change = last.price - first.price;
  const percent = (change / first.price) * 100;
  const moved =
    Math.round(Math.abs(change) * 100) === 0
      ? 'unchanged'
      : `${change > 0 ? 'up' : 'down'} ${formatPrice(Math.abs(change))} (${formatChangePercent(percent)})`;
  return `${head}: from ${formatPrice(first.price)} to ${formatPrice(last.price)}, ${moved}. Low ${formatPrice(low)}, high ${formatPrice(high)}.`;
}
