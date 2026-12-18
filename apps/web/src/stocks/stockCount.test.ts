import { describe, expect, it } from 'vitest';
import { readStocks, stocksSuffix } from './stockCount.ts';

describe('readStocks', () => {
  it('is the default without the parameter', () => {
    expect(readStocks('')).toEqual({ count: 151, dirty: false });
    expect(readStocks('view=watchlist')).toEqual({ count: 151, dirty: false });
  });

  it('accepts the four sizes', () => {
    for (const count of [151, 1000, 5000, 20000]) {
      expect(readStocks(`stocks=${count}`)).toEqual({ count, dirty: false });
    }
  });

  it('marks anything else as unusable and uses the default', () => {
    for (const search of [
      'stocks=7',
      'stocks=abc',
      'stocks=',
      'stocks=01000',
      'stocks=1,000',
      'stocks=1000&stocks=5000',
      'stocks=1000&stocks=1000',
    ]) {
      expect(readStocks(search)).toEqual({ count: 151, dirty: true });
    }
  });
});

describe('stocksSuffix', () => {
  it('adds nothing for the default size', () => {
    expect(stocksSuffix(151)).toBe('');
    expect(stocksSuffix(20000)).toBe('?stocks=20000');
    expect(stocksSuffix(5000, '&')).toBe('&stocks=5000');
  });
});
