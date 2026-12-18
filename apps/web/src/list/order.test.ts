import { describe, expect, it } from 'vitest';
import {
  buildIndex,
  DEFAULT_SORT,
  firstDirection,
  isRankKey,
  rankedOrder,
  selectInOrder,
  selectStocks,
  staticOrder,
} from './order.ts';

const stock = (symbol: string, name: string, sector: string) => ({ symbol, name, sector });
const stocks = [
  stock('MSFT', 'Microsoft Corporation', 'Technology'),
  stock('AAPL', 'Apple Inc.', 'Technology'),
  stock('MU', 'Micron Technology, Inc.', 'Technology'),
  stock('JPM', 'JPMorgan Chase & Co.', 'Financials'),
  stock('XOM', 'Exxon Mobil Corporation', 'Energy'),
  stock('BRK.B', 'Berkshire Hathaway Inc. Class B', 'Financials'),
];
const index = buildIndex(stocks);
const symbols = (sort = DEFAULT_SORT, query = '') =>
  selectStocks(index, sort, query).map((s) => s.symbol);

describe('Search', () => {
  it('by symbol, ignoring case', () => {
    expect(symbols(DEFAULT_SORT, 'aapl')).toEqual(['AAPL']);
  });

  it('by company name, ignoring case and surrounding spaces', () => {
    expect(symbols(DEFAULT_SORT, ' micro ')).toEqual(['MSFT', 'MU']);
    expect(symbols(DEFAULT_SORT, 'MICRON')).toEqual(['MU']);
  });

  it('does not match across the symbol and the name', () => {
    expect(symbols(DEFAULT_SORT, 'aapl apple')).toEqual([]);
  });

  it('no match gives an empty list', () => {
    expect(symbols(DEFAULT_SORT, 'zzz')).toEqual([]);
  });
});

describe('Sort', () => {
  it('defaults to symbol A to Z', () => {
    expect(symbols()).toEqual(['AAPL', 'BRK.B', 'JPM', 'MSFT', 'MU', 'XOM']);
  });

  it('symbol Z to A', () => {
    expect(symbols({ key: 'symbol', direction: 'desc' })).toEqual([
      'XOM',
      'MU',
      'MSFT',
      'JPM',
      'BRK.B',
      'AAPL',
    ]);
  });

  it('sector A to Z keeps symbol order inside a sector', () => {
    expect(symbols({ key: 'sector', direction: 'asc' })).toEqual([
      'XOM',
      'BRK.B',
      'JPM',
      'AAPL',
      'MSFT',
      'MU',
    ]);
  });

  it('sector Z to A reverses the sectors, not the symbols', () => {
    expect(symbols({ key: 'sector', direction: 'desc' })).toEqual([
      'AAPL',
      'MSFT',
      'MU',
      'BRK.B',
      'JPM',
      'XOM',
    ]);
  });

  it('applies the search inside the order', () => {
    expect(symbols({ key: 'sector', direction: 'asc' }, 'corporation')).toEqual(['XOM', 'MSFT']);
  });
});

describe('Sort by a live value', () => {
  const ranked = (symbols: string[], direction: 'asc' | 'desc', query = '') =>
    selectInOrder(index, rankedOrder(index, symbols, direction), query).map((s) => s.symbol);
  const rank = ['XOM', 'MU', 'AAPL', 'JPM', 'BRK.B', 'MSFT']; // ascending by the value

  it('the numeric keys are rank keys, whose first press is high to low', () => {
    expect(['price', 'change', 'changePercent'].every((k) => isRankKey(k as 'price'))).toBe(true);
    expect(isRankKey('symbol') || isRankKey('sector')).toBe(false);
    expect(firstDirection('price')).toBe('desc');
    expect(firstDirection('sector')).toBe('asc');
  });

  it('has no order of its own without a rank', () => {
    expect(staticOrder(index, { key: 'price', direction: 'desc' })).toBeNull();
  });

  it('low to high is the rank order, high to low its reverse', () => {
    expect(ranked(rank, 'asc')).toEqual(rank);
    expect(ranked(rank, 'desc')).toEqual([...rank].reverse());
  });

  it('puts stocks the rank does not hold after the ranked ones, in symbol order', () => {
    expect(ranked(['MU', 'JPM'], 'asc')).toEqual(['MU', 'JPM', 'AAPL', 'BRK.B', 'MSFT', 'XOM']);
    expect(ranked(['MU', 'JPM'], 'desc')).toEqual(['JPM', 'MU', 'AAPL', 'BRK.B', 'MSFT', 'XOM']);
  });

  it('skips symbols not in the list and repeats', () => {
    expect(ranked(['ZZZ', 'MU', 'MU', 'JPM'], 'asc').slice(0, 3)).toEqual(['MU', 'JPM', 'AAPL']);
  });

  it('applies the search inside the rank order', () => {
    expect(ranked(rank, 'desc', 'corporation')).toEqual(['MSFT', 'XOM']);
  });
});

describe('Sector filter and market cap order', () => {
  const capped = [
    { ...stock('MSFT', 'Microsoft Corporation', 'Technology'), marketCap: 3.2e12 },
    { ...stock('AAPL', 'Apple Inc.', 'Technology'), marketCap: 3.48e12 },
    { ...stock('JPM', 'JPMorgan Chase & Co.', 'Financials'), marketCap: 675e9 },
    stock('XOM', 'Exxon Mobil Corporation', 'Energy'),
  ];
  const withCaps = buildIndex(capped);
  const names = (order: readonly number[]) =>
    selectInOrder(withCaps, order, '').map((s) => s.symbol);

  it('lists the sectors A to Z', () => {
    expect(withCaps.sectors).toEqual(['Energy', 'Financials', 'Technology']);
  });

  it('market cap sorts high to low first, a stock without one last either way', () => {
    expect(firstDirection('marketCap')).toBe('desc');
    expect(names(staticOrder(withCaps, { key: 'marketCap', direction: 'desc' }) ?? [])).toEqual([
      'AAPL',
      'MSFT',
      'JPM',
      'XOM',
    ]);
    expect(names(staticOrder(withCaps, { key: 'marketCap', direction: 'asc' }) ?? [])).toEqual([
      'JPM',
      'MSFT',
      'AAPL',
      'XOM',
    ]);
  });

  it('volume is a ranked key (the server orders it)', () => {
    expect(isRankKey('volume')).toBe(true);
    expect(firstDirection('volume')).toBe('desc');
    expect(staticOrder(withCaps, { key: 'volume', direction: 'desc' })).toBeNull();
  });

  it('filters by sector after the order, together with the search', () => {
    const order = staticOrder(withCaps, { key: 'marketCap', direction: 'desc' }) ?? [];
    expect(selectInOrder(withCaps, order, '', 'Technology').map((s) => s.symbol)).toEqual([
      'AAPL',
      'MSFT',
    ]);
    expect(selectInOrder(withCaps, order, 'micro', 'Technology').map((s) => s.symbol)).toEqual([
      'MSFT',
    ]);
    expect(selectInOrder(withCaps, order, 'micro', 'Energy')).toEqual([]);
  });
});
