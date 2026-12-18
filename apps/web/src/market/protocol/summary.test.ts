import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseSummary, SummaryLoadError } from './summary.ts';

const example = JSON.parse(
  readFileSync(
    new URL('../../../../../docs/api/examples/rest/get-api-stocks-symbol.json', import.meta.url),
    'utf8',
  ),
) as Record<string, unknown> & { ranges: Record<string, unknown> };

describe('GET /api/stocks/{symbol} example', () => {
  it('parses into the stock and its four ranges', () => {
    const { stock, ranges } = parseSummary(example);
    expect(stock).toEqual({
      symbol: 'AAPL',
      name: example.name,
      sector: example.sector,
      marketCap: example.marketCap,
      averageVolume: example.averageVolume,
    });
    expect(Object.keys(ranges).sort()).toEqual(['1D', '1M', '1W', '1Y']);
    expect(ranges['1D']).toEqual(example.ranges['1D']);
  });

  it('ignores unknown fields and ranges, and drops a bad range alone', () => {
    const { stock, ranges } = parseSummary({
      ...example,
      future: true,
      ranges: { ...example.ranges, '5Y': { first: 1, low: 1, high: 1 }, '1W': { first: -1 } },
    });
    expect(stock).not.toHaveProperty('future');
    expect(Object.keys(ranges).sort()).toEqual(['1D', '1M', '1Y']);
  });

  it('rejects a body that is not a stock summary', () => {
    expect(() => parseSummary({ stocks: [] })).toThrow(SummaryLoadError);
  });
});
