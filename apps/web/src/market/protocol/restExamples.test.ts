import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseStocks, type RestStats } from './rest.ts';

const dir = new URL('../../../../../docs/api/examples/rest/', import.meta.url);
const example = (name: string): unknown =>
  JSON.parse(readFileSync(new URL(`${name}.json`, dir), 'utf8'));

const stats = (): RestStats => ({ invalidStocks: 0 });
const stock = (symbol: string) => ({ symbol, name: `${symbol} Inc.`, sector: 'Technology' });

describe('GET /api/stocks example', () => {
  it('parses with every entry kept', () => {
    const s = stats();
    const body = example('get-api-stocks') as { stocks: unknown[] };
    const stocks = parseStocks(body, s);
    expect(stocks).toEqual(body.stocks);
    expect(stocks.some((x) => x.symbol === 'BRK.B')).toBe(true);
    expect(s.invalidStocks).toBe(0);
  });

  it('ignores unknown fields', () => {
    const stocks = parseStocks({ extra: 1, stocks: [{ ...stock('AAPL'), future: true }] }, stats());
    expect(stocks).toEqual([stock('AAPL')]);
  });
});
