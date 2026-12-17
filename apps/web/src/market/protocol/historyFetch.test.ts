// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest';
import { fetchHistory, HistoryLoadError, HistoryNotFoundError } from './history.ts';

const body = {
  symbol: 'AAPL',
  range: '1D',
  intervalMs: 300_000,
  points: [
    { ts: 0, price: 230.12 },
    { ts: 300_000, price: 230.41 },
  ],
};
const json = (value: unknown, status = 200) =>
  new Response(JSON.stringify(value), { status, headers: { 'Content-Type': 'application/json' } });

describe('fetchHistory', () => {
  it('reads the body of a 200', async () => {
    const fetchFn = vi.fn(async () => json(body));
    const history = await fetchHistory('AAPL', '1D', undefined, fetchFn as unknown as typeof fetch);
    expect(history.points.length).toBeGreaterThan(0);
    expect(String((fetchFn.mock.calls[0] as unknown[])[0])).toMatch(
      /\/api\/stocks\/AAPL\/history\?range=1D$/,
    );
  });

  it('throws the not-found error on a 404', async () => {
    const fetchFn = vi.fn(async () => json({ code: 'not_found', message: 'x' }, 404));
    await expect(
      fetchHistory('NOPE', '1D', undefined, fetchFn as unknown as typeof fetch),
    ).rejects.toBeInstanceOf(HistoryNotFoundError);
  });

  it('throws a load error for an answer about another symbol or range', async () => {
    const other = vi.fn(async () => json({ ...body, range: '1D' }));
    await expect(
      fetchHistory('AAPL', '1W', undefined, other as unknown as typeof fetch),
    ).rejects.toBeInstanceOf(HistoryLoadError);
    const symbol = vi.fn(async () => json({ ...body, symbol: 'MSFT' }));
    await expect(
      fetchHistory('AAPL', '1D', undefined, symbol as unknown as typeof fetch),
    ).rejects.toBeInstanceOf(HistoryLoadError);
  });

  it('throws a load error on a 500, a network error and a body that is not JSON', async () => {
    const f500 = vi.fn(async () => json({ code: 'internal_error', message: 'x' }, 500));
    await expect(
      fetchHistory('AAPL', '1D', undefined, f500 as unknown as typeof fetch),
    ).rejects.toMatchObject({ name: 'HistoryLoadError', status: 500 });
    const down = vi.fn(async () => {
      throw new TypeError('Failed to fetch');
    });
    await expect(
      fetchHistory('AAPL', '1D', undefined, down as unknown as typeof fetch),
    ).rejects.toBeInstanceOf(HistoryLoadError);
    const text = vi.fn(async () => new Response('<html>', { status: 200 }));
    await expect(
      fetchHistory('AAPL', '1D', undefined, text as unknown as typeof fetch),
    ).rejects.toBeInstanceOf(HistoryLoadError);
  });
});
