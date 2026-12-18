import type { HistoryPoint, Range } from '@/market/protocol/history.ts';

/** The names of the range cards, which are also the range tabs. */
export const RANGE_NAMES: Record<Range, string> = {
  '1D': 'Past day',
  '1W': 'Past week',
  '1M': 'Past month',
  '1Y': 'Past year',
};

export interface RangeFigures {
  /** Change in percent from the range's first price to the latest price; NaN when unknown. */
  change: number;
  low: number;
  high: number;
}

/** A range's first, lowest and highest price, from a summary or from loaded points. */
export interface RangeBase {
  first: number;
  low: number;
  high: number;
  /** The latest price the base knows (a history's last point); a summary has none. */
  last?: number;
}

/** First, lowest, highest and last price of loaded history points; null with none. */
export function baseOfPoints(points: readonly HistoryPoint[]): RangeBase | null {
  const first = points[0];
  const last = points.at(-1);
  if (!first || !last) return null;
  let low = first.price;
  let high = first.price;
  for (const point of points) {
    if (point.price < low) low = point.price;
    if (point.price > high) high = point.price;
  }
  return { first: first.price, low, high, last: last.price };
}

/**
 * A range's change, low and high from its base and the latest live price (the base's own last
 * price when there is no live price yet). The low and high widen to take the price in. Without
 * any latest price the change is NaN (shown as a dash). Null without a usable base.
 */
export function rangeFigures(
  base: RangeBase | null | undefined,
  price: number | undefined,
): RangeFigures | null {
  if (!base || !(base.first > 0)) return null;
  const latest = typeof price === 'number' && Number.isFinite(price) ? price : base.last;
  if (latest === undefined) return { change: Number.NaN, low: base.low, high: base.high };
  return {
    change: ((latest - base.first) / base.first) * 100,
    low: Math.min(base.low, latest),
    high: Math.max(base.high, latest),
  };
}
