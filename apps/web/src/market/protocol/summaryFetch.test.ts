// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest';
import { fetchSummary, StockNotFoundError, SummaryLoadError, summaryPath } from './summary.ts';

const example = {
  symbol: 'AAPL',
  name: 'Apple Inc.',
  sector: 'Technology',
  ranges: { '1D': { first: 100, low: 99, high: 101 } },
};

const answer = (body: unknown, status = 200) =>
  vi.fn(async () => new Response(JSON.stringify(body), { status }));

describe('fetchSummary', () => {
  it('asks for the encoded symbol', async () => {
    const fetchFn = answer({ ...example, symbol: 'BRK.B' });
    await fetchSummary('BRK.B', undefined, fetchFn);
    expect(String((fetchFn.mock.calls[0] as unknown[])[0])).toContain(summaryPath('BRK.B'));
    expect(summaryPath('BRK.B')).toBe('/api/stocks/BRK.B');
  });

  it('throws not found on 404, and a load error on other statuses or another symbol', async () => {
    await expect(
      fetchSummary('NOPE', undefined, answer({ code: 'not_found' }, 404)),
    ).rejects.toBeInstanceOf(StockNotFoundError);
    await expect(fetchSummary('AAPL', undefined, answer({}, 500))).rejects.toBeInstanceOf(
      SummaryLoadError,
    );
    await expect(fetchSummary('MSFT', undefined, answer(example))).rejects.toBeInstanceOf(
      SummaryLoadError,
    );
  });
});
