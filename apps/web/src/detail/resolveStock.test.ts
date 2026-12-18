import { describe, expect, it } from 'vitest';
import { resolveStock, type StockSources } from './resolveStock.ts';

const aapl = { symbol: 'AAPL', name: 'Apple Inc.', sector: 'Technology' };
const cachedAapl = { ...aapl, name: 'Apple (cached)' };
const none: StockSources = {
  summary: undefined,
  notFound: false,
  summaryFailed: false,
  cached: undefined,
};

describe('resolveStock', () => {
  it('waits with nothing known yet', () => {
    expect(resolveStock('AAPL', none)).toEqual({ kind: 'loading' });
  });

  it('shows cached facts at once, then the summary’s', () => {
    expect(resolveStock('AAPL', { ...none, cached: cachedAapl })).toEqual({
      kind: 'known',
      stock: cachedAapl,
    });
    expect(resolveStock('AAPL', { ...none, cached: cachedAapl, summary: aapl })).toEqual({
      kind: 'known',
      stock: aapl,
    });
  });

  it('is unknown only on a 404 or a symbol that cannot be one, whatever the cache holds', () => {
    expect(resolveStock('NOPE', { ...none, notFound: true })).toEqual({ kind: 'unknown' });
    expect(resolveStock('AAPL', { ...none, notFound: true, cached: cachedAapl })).toEqual({
      kind: 'unknown',
    });
    expect(resolveStock('aapl', none)).toEqual({ kind: 'unknown' });
  });

  it('fails when the summary fails and nothing is cached, and stays up when it is', () => {
    expect(resolveStock('AAPL', { ...none, summaryFailed: true })).toEqual({ kind: 'failed' });
    expect(resolveStock('AAPL', { ...none, summaryFailed: true, cached: cachedAapl })).toEqual({
      kind: 'known',
      stock: cachedAapl,
    });
  });
});
