import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { HistoryLoadError, type HistoryStats, historyPath, parseHistory } from './history.ts';

const dir = new URL('../../../../../docs/api/examples/rest/', import.meta.url);
const example = (name: string): Record<string, unknown> =>
  JSON.parse(readFileSync(new URL(`${name}.json`, dir), 'utf8'));

const stats = (): HistoryStats => ({ invalidPoints: 0 });
describe('GET /api/stocks/{symbol}/history example', () => {
  it('parses with every point kept', () => {
    const s = stats();
    const body = example('get-api-stocks-symbol-history');
    const history = parseHistory(body, s);
    expect(history.symbol).toBe('AAPL');
    expect(history.range).toBe('1D');
    expect(history.intervalMs).toBe(300_000);
    expect(history.points).toEqual(body.points);
    expect(s.invalidPoints).toBe(0);
  });

  it('ignores unknown fields', () => {
    const body = example('get-api-stocks-symbol-history');
    const history = parseHistory({ ...body, future: 1 }, stats());
    expect(history.points.length).toBeGreaterThan(0);
  });

  it('builds the documented address', () => {
    expect(historyPath('BRK.B', '1W')).toBe('/api/stocks/BRK.B/history?range=1W');
  });
});

describe('parseHistory', () => {
  const base = example('get-api-stocks-symbol-history');
  const points = base.points as Array<{ ts: number; price: number }>;

  it('drops and counts an invalid point', () => {
    const s = stats();
    const history = parseHistory(
      { ...base, points: [...points, { ts: 'x', price: 1 }, { ts: 1.5, price: 1 }, null] },
      s,
    );
    expect(history.points).toEqual(points);
    expect(s.invalidPoints).toBe(3);
  });

  it('sorts by ts and keeps one point per ts', () => {
    const s = stats();
    const [a, b, c] = points as [(typeof points)[0], (typeof points)[0], (typeof points)[0]];
    const history = parseHistory({ ...base, points: [c, a, { ...a, price: 9 }, b] }, s);
    expect(history.points).toEqual([a, b, c]);
    expect(s.invalidPoints).toBe(1);
  });

  it('is an error without a points array', () => {
    const { points: _omit, ...rest } = base;
    expect(() => parseHistory(rest, stats())).toThrow(HistoryLoadError);
    expect(() => parseHistory({ ...base, points: 'no' }, stats())).toThrow(HistoryLoadError);
  });
});
