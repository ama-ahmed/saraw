import { describe, expect, it } from 'vitest';
import { resolveStock } from './resolveStock.ts';

const aapl = { symbol: 'AAPL', name: 'Apple Inc.', sector: 'Technology' };
const START = 1000;
const list = (over: Partial<Parameters<typeof resolveStock>[1]> = {}) => ({
  data: undefined,
  dataUpdatedAt: 0,
  isError: false,
  ...over,
});

describe('resolveStock', () => {
  it('knows a stock in the list, fresh or cached', () => {
    expect(resolveStock('AAPL', list({ data: [aapl], dataUpdatedAt: 1 }), false, START)).toEqual({
      kind: 'known',
      stock: aapl,
    });
  });

  it('waits for the list, and for a fresh one when only a cached list lacks the symbol', () => {
    expect(resolveStock('AAPL', list(), false, START)).toEqual({ kind: 'loading' });
    expect(resolveStock('AAPL', list({ data: [], dataUpdatedAt: 1 }), false, START)).toEqual({
      kind: 'loading',
    });
  });

  it('is unknown when a list fetched in this page load lacks it', () => {
    expect(
      resolveStock('ZZZ', list({ data: [aapl], dataUpdatedAt: START + 1 }), false, START),
    ).toEqual({ kind: 'unknown' });
  });

  it('is unknown when the history said 404, or the symbol could never be one', () => {
    expect(resolveStock('ZZZ', list(), true, START)).toEqual({ kind: 'unknown' });
    expect(resolveStock('aapl', list({ data: [aapl] }), false, START)).toEqual({ kind: 'unknown' });
  });

  it('fails when the list failed and nothing is cached', () => {
    expect(resolveStock('AAPL', list({ isError: true }), false, START)).toEqual({ kind: 'failed' });
  });
});
