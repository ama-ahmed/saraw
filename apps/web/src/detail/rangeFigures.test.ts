import { describe, expect, it } from 'vitest';
import { addTick, MAX_TICKS, type Tick } from './LiveTicks.tsx';
import { baseOfPoints, rangeFigures } from './rangeFigures.ts';

const points = (...prices: number[]) => prices.map((price, i) => ({ ts: i * 1000, price }));

describe('rangeFigures', () => {
  it('measures from the first point to the latest price', () => {
    const figures = rangeFigures(baseOfPoints(points(200, 190, 210, 205)), 220);
    expect(figures?.change).toBeCloseTo(10);
    expect(figures).toMatchObject({ low: 190, high: 220 });
  });

  it('uses the last point when there is no live price yet', () => {
    const figures = rangeFigures(baseOfPoints(points(100, 95, 98)), undefined);
    expect(figures?.change).toBeCloseTo(-2);
    expect(figures).toMatchObject({ low: 95, high: 100 });
  });

  it('takes a live price below the range as the new low', () => {
    expect(rangeFigures(baseOfPoints(points(100, 101)), 90)).toMatchObject({ low: 90, high: 101 });
  });

  it('has nothing to show without points', () => {
    expect(rangeFigures(baseOfPoints([]), 100)).toBeNull();
  });

  it('takes a summary range: change from its first price, low and high widened by the price', () => {
    const figures = rangeFigures({ first: 200, low: 190, high: 210 }, 220);
    expect(figures?.change).toBeCloseTo(10);
    expect(figures).toMatchObject({ low: 190, high: 220 });
  });

  it('knows no change for a summary range before the first live price', () => {
    const figures = rangeFigures({ first: 200, low: 190, high: 210 }, undefined);
    expect(Number.isNaN(figures?.change)).toBe(true);
    expect(figures).toMatchObject({ low: 190, high: 210 });
  });
});

describe('addTick', () => {
  it('keeps the newest first and at most nine', () => {
    let ticks: Tick[] = [];
    for (let id = 1; id <= 12; id++) ticks = addTick(ticks, { id, ts: id, price: id, delta: 1 });
    expect(ticks).toHaveLength(MAX_TICKS);
    expect(ticks.map((t) => t.id)).toEqual([12, 11, 10, 9, 8, 7, 6, 5, 4]);
  });
});
