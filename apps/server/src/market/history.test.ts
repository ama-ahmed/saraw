import { describe, expect, it } from 'vitest';
import { HISTORY_RANGES, type HistoryRange } from '../protocol/index.ts';
import { history, RANGES } from './history.ts';
import { Simulator } from './simulator.ts';
import { buildUniverse } from './universe.ts';

const NOW = 1_797_521_234_567;
const ranges = HISTORY_RANGES as readonly HistoryRange[];

describe('history', () => {
  it.each(ranges)('has one point per interval for %s, ending in the running interval', (range) => {
    const spec = RANGES[range];
    const h = history('AAPL', range, 230.12, NOW);
    expect(h.intervalMs).toBe(spec.intervalMs);
    expect(h.points).toHaveLength(spec.points);
    h.points.forEach((p, i) => {
      expect(p.ts % spec.intervalMs).toBe(0);
      expect(Number.isInteger(p.ts)).toBe(true);
      if (i > 0) expect(p.ts - (h.points[i - 1]?.ts ?? 0)).toBe(spec.intervalMs);
    });
    expect(h.points.at(-1)?.ts).toBe(Math.floor(NOW / spec.intervalMs) * spec.intervalMs);
  });

  it('has the documented counts and intervals', () => {
    expect(ranges.map((r) => [RANGES[r].points, RANGES[r].intervalMs])).toEqual([
      [288, 300_000],
      [336, 1_800_000],
      [360, 7_200_000],
      [365, 86_400_000],
    ]);
  });

  it('ends at the simulator quote for every range', () => {
    const universe = buildUniverse();
    const sim = new Simulator(universe, { now: () => NOW });
    for (let i = 0; i < 300; i++) sim.step();
    const index = sim.indexOf('AAPL') ?? -1;
    const price = sim.quote(index).price;
    for (const range of ranges) {
      expect(history('AAPL', range, price, NOW).points.at(-1)?.price).toBe(price);
    }
  });

  it('is the same on every call and after a restart', () => {
    for (const range of ranges) {
      expect(history('AAPL', range, 100, NOW)).toEqual(history('AAPL', range, 100, NOW));
    }
  });

  it('keeps the shape of the past when the window slides', () => {
    const a = history('AAPL', '1D', 230, NOW);
    const b = history('AAPL', '1D', 231.5, NOW + 600_000);
    const byTs = new Map(b.points.map((p) => [p.ts, p.price]));
    let compared = 0;
    for (let i = 1; i < a.points.length - 1; i++) {
      const p0 = a.points[i - 1];
      const p1 = a.points[i];
      const q0 = byTs.get(p0?.ts ?? 0);
      const q1 = byTs.get(p1?.ts ?? 0);
      if (!p0 || !p1 || q0 === undefined || q1 === undefined) continue;
      compared++;
      expect(Math.abs(q1 / q0 - p1.price / p0.price)).toBeLessThan(0.0001);
    }
    expect(compared).toBeGreaterThan(200);
  });

  it('gives different stocks different paths', () => {
    const steps = (symbol: string) =>
      history(symbol, '1W', 100, NOW).points.map((p, i, all) => p.price / (all[i - 1]?.price ?? 1));
    expect(steps('AAPL')).not.toEqual(steps('MSFT'));
  });

  it('keeps every price, step and band inside the limits for the default universe', () => {
    for (const stock of buildUniverse()) {
      for (const range of ranges) {
        const spec = RANGES[range];
        const { points } = history(stock.symbol, range, stock.referencePrice, NOW);
        const last = points.at(-1)?.price ?? 0;
        points.forEach((p, i) => {
          expect(p.price).toBeGreaterThanOrEqual(0.01);
          expect(Math.abs(p.price * 100 - Math.round(p.price * 100))).toBeLessThan(1e-6);
          // Allow one cent of rounding on each price.
          const tol = 0.01;
          expect(Math.abs(p.price - last)).toBeLessThanOrEqual(last * spec.band + tol);
          const prev = points[i - 1];
          if (prev) {
            expect(Math.abs(p.price - prev.price)).toBeLessThanOrEqual(
              prev.price * spec.stepLimit + tol,
            );
          }
        });
      }
    }
  });

  it('stays at or above $0.01 for a stock at the floor', () => {
    const { points } = history('PENNY', '1Y', 0.01, NOW);
    expect(points.every((p) => p.price >= 0.01)).toBe(true);
    expect(points.at(-1)?.price).toBe(0.01);
  });

  it('computes one 1Y history in under 2 ms', () => {
    history('AAPL', '1Y', 230, NOW);
    const runs = 50;
    const start = performance.now();
    for (let i = 0; i < runs; i++) history('AAPL', '1Y', 230 + i / 100, NOW);
    expect((performance.now() - start) / runs).toBeLessThan(2);
  });
});
