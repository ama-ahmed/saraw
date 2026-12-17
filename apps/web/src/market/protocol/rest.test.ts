// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { fetchStocks, parseStocks, type RestStats } from './rest.ts';

const stats = (): RestStats => ({ invalidStocks: 0 });
const stock = (symbol: string) => ({ symbol, name: `${symbol} Inc.`, sector: 'Technology' });

function respond(status: number, body: unknown): typeof fetch {
  return async () =>
    new Response(typeof body === 'string' ? body : JSON.stringify(body), { status });
}

describe('parseStocks', () => {
  it('drops invalid entries and counts them', () => {
    const s = stats();
    const stocks = parseStocks({ stocks: [stock('AAPL'), stock('aapl'), stock('MSFT')] }, s);
    expect(stocks.map((x) => x.symbol)).toEqual(['AAPL', 'MSFT']);
    expect(s.invalidStocks).toBe(1);
  });

  it('drops entries with an empty name or a repeated symbol', () => {
    const s = stats();
    const stocks = parseStocks(
      { stocks: [stock('AAPL'), { ...stock('MSFT'), name: '' }, stock('AAPL'), 42, null] },
      s,
    );
    expect(stocks).toHaveLength(1);
    expect(s.invalidStocks).toBe(4);
  });

  it('throws when there is no stocks array', () => {
    expect(() => parseStocks({ items: [] }, stats())).toThrow();
    expect(() => parseStocks(null, stats())).toThrow();
    expect(() => parseStocks({ stocks: 'x' }, stats())).toThrow();
  });
});

describe('fetchStocks', () => {
  it('returns the stocks of a 200', async () => {
    const stocks = await fetchStocks(undefined, respond(200, { stocks: [stock('AAPL')] }));
    expect(stocks).toEqual([stock('AAPL')]);
  });

  it('throws on a status other than 2xx', async () => {
    await expect(
      fetchStocks(undefined, respond(500, { code: 'internal_error', message: 'x' })),
    ).rejects.toMatchObject({ status: 500 });
  });

  it('throws on a body that is not JSON or has no stocks', async () => {
    await expect(fetchStocks(undefined, respond(200, 'nope'))).rejects.toThrow();
    await expect(fetchStocks(undefined, respond(200, { items: [] }))).rejects.toThrow();
  });
});
