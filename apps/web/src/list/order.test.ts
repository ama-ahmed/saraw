import { describe, expect, it } from 'vitest';
import { buildIndex, DEFAULT_SORT, selectStocks } from './order.ts';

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
