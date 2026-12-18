import type { HistoryPoint, Range } from '@/market/protocol/history.ts';

/** The names of the range cards, which are also the range tabs. */
export const RANGE_NAMES: Record<Range, string> = {
  '1D': 'Past day',
  '1W': 'Past week',
  '1M': 'Past month',
  '1Y': 'Past year',
};

export interface RangeFigures {
  /** Change in percent from the first point of the range to the latest price. */
  change: number;
  low: number;
  high: number;
}

/**
 * A range's change, low and high, from its loaded points and the latest live price (the history's
 * last point when there is no live price yet). Null with no points.
 */
export function rangeFigures(
  points: readonly HistoryPoint[],
  price: number | undefined,
): RangeFigures | null {
  const first = points[0];
  const lastPoint = points.at(-1);
  if (!first || !lastPoint || !(first.price > 0)) return null;
  const latest = typeof price === 'number' && Number.isFinite(price) ? price : lastPoint.price;
  let low = latest;
  let high = latest;
  for (const point of points) {
    if (point.price < low) low = point.price;
    if (point.price > high) high = point.price;
  }
  return { change: ((latest - first.price) / first.price) * 100, low, high };
}
