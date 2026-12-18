import type { HistoryRange, HistoryResponse } from '../protocol/index.ts';
import { PRICE_FLOOR } from './simulator.ts';

export interface RangeSpec {
  intervalMs: number;
  points: number;
  /** Largest share a price may move between two consecutive points. */
  stepLimit: number;
  /** Largest share a point may be away from the last point's price. */
  band: number;
  /** `max-age` of the `200`, in seconds. */
  maxAge: number;
}

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

export const RANGES: Record<HistoryRange, RangeSpec> = {
  '1D': { intervalMs: 5 * MINUTE, points: 288, stepLimit: 0.005, band: 0.05, maxAge: 60 },
  '1W': { intervalMs: 30 * MINUTE, points: 336, stepLimit: 0.01, band: 0.1, maxAge: 300 },
  '1M': { intervalMs: 2 * HOUR, points: 360, stepLimit: 0.02, band: 0.2, maxAge: 900 },
  '1Y': { intervalMs: DAY, points: 365, stepLimit: 0.04, band: 0.5, maxAge: 3600 },
};

// Value noise octaves: lattice spacing in intervals, and each one's share of the amplitude.
const OCTAVES = [
  { scale: 96, weight: 0.5 },
  { scale: 24, weight: 0.3 },
  { scale: 6, weight: 0.15 },
  { scale: 2, weight: 0.05 },
] as const;

/** Share of each limit the construction uses, the rest absorbs rounding. */
const SAFETY = 0.9;

/**
 * Amplitude of each octave for a range. Octave values lie in [-1, 1], so a point is within
 * 2 * sum(amplitudes) of any other. Between neighbours an octave of spacing S moves by at most
 * min(2, 3 / S) of its amplitude (smoothstep slope is at most 1.5). Both bounds are scaled to
 * stay inside the range's limits, whatever the seed.
 */
function amplitudes(spec: RangeSpec): number[] {
  const bandBudget = (SAFETY * Math.log(1 + spec.band)) / 2;
  const stepBudget = SAFETY * Math.log(1 + spec.stepLimit);
  const stepPerUnit = OCTAVES.reduce((sum, o) => sum + o.weight * Math.min(2, 3 / o.scale), 0);
  const unit = Math.min(bandBudget, stepBudget / stepPerUnit);
  return OCTAVES.map((o) => o.weight * unit);
}

const AMPLITUDES = Object.fromEntries(
  (Object.keys(RANGES) as HistoryRange[]).map((r) => [r, amplitudes(RANGES[r])]),
) as Record<HistoryRange, number[]>;

function fnv1a(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** A hashed value in [-1, 1] for lattice point `j` of one octave. */
function lattice(seed: number, j: number): number {
  let h = Math.imul(seed ^ Math.imul(j, 0x9e3779b1), 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return ((h >>> 0) / 4294967296) * 2 - 1;
}

function noise(seed: number, scale: number, k: number): number {
  const x = k / scale;
  const j = Math.floor(x);
  const t = x - j;
  const s = t * t * (3 - 2 * t);
  const a = lattice(seed, j);
  const b = lattice(seed, j + 1);
  return a + (b - a) * s;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

/**
 * The history of one stock: a pure function of symbol, range, current price and time. The log
 * level of interval `k` depends only on symbol, range and `k`; the curve is scaled so the
 * interval holding `now` is exactly the current price.
 */
export function history(
  symbol: string,
  range: HistoryRange,
  currentPrice: number,
  now: number,
): HistoryResponse {
  const spec = RANGES[range];
  const at = priceAt(symbol, range, currentPrice, now);
  const last = Math.floor(now / spec.intervalMs);
  const points = [];
  for (let n = 0; n < spec.points; n++) {
    points.push({ ts: (last - (spec.points - 1) + n) * spec.intervalMs, price: at(n) });
  }
  return { symbol, range, intervalMs: spec.intervalMs, points };
}

/** Returns the price of point `n` (0 = oldest) of a history, computing only that point. */
function priceAt(
  symbol: string,
  range: HistoryRange,
  currentPrice: number,
  now: number,
): (n: number) => number {
  const spec = RANGES[range];
  const amps = AMPLITUDES[range];
  const seeds = OCTAVES.map((_, i) => fnv1a(`${symbol}|${range}|${i}`));
  const level = (k: number) => {
    let sum = 0;
    for (let i = 0; i < OCTAVES.length; i++) {
      sum += (amps[i] ?? 0) * noise(seeds[i] ?? 0, OCTAVES[i]?.scale ?? 1, k);
    }
    return sum;
  };
  const last = Math.floor(now / spec.intervalMs);
  const lastLevel = level(last);
  return (n) => {
    const k = last - (spec.points - 1) + n;
    return k === last
      ? currentPrice
      : Math.max(PRICE_FLOOR, round2(currentPrice * Math.exp(level(k) - lastLevel)));
  };
}

export const SPARK_POINTS = 32;

/**
 * The `spark` of a snapshot quote: 32 points of the `1D` history, the ones at indices
 * floor(i * 287 / 31), so the last is the live price. Computes only those 32 points.
 */
export function spark(symbol: string, currentPrice: number, now: number): number[] {
  const at = priceAt(symbol, '1D', currentPrice, now);
  const top = RANGES['1D'].points - 1;
  const out: number[] = [];
  for (let i = 0; i < SPARK_POINTS; i++) {
    out.push(at(Math.floor((i * top) / (SPARK_POINTS - 1))));
  }
  return out;
}
