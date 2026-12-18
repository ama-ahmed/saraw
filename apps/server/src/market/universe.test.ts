import { describe, expect, it } from 'vitest';
import { SYMBOL_PATTERN } from '../protocol/index.ts';
import { buildUniverse, parseStockCount, UNIVERSE_SIZE } from './universe.ts';

describe('default universe', () => {
  const stocks = buildUniverse();
  it('holds 140 to 160 stocks', () => {
    expect(stocks.length).toBeGreaterThanOrEqual(140);
    expect(stocks.length).toBeLessThanOrEqual(160);
  });
  it('has unique, well-formed symbols and complete stocks', () => {
    expect(new Set(stocks.map((s) => s.symbol)).size).toBe(stocks.length);
    for (const s of stocks) {
      expect(s.symbol).toMatch(SYMBOL_PATTERN);
      expect(s.name.length).toBeGreaterThan(0);
      expect(s.sector.length).toBeGreaterThan(0);
      expect(s.referencePrice).toBeGreaterThan(0);
      expect(Math.round(s.referencePrice * 100) / 100).toBe(s.referencePrice);
    }
  });
  it('includes the symbols used in docs/api/examples and not NOPE', () => {
    const symbols = new Set(stocks.map((s) => s.symbol));
    for (const s of ['AAPL', 'MSFT', 'NVDA', 'TSLA']) expect(symbols.has(s)).toBe(true);
    expect(symbols.has('NOPE')).toBe(false);
  });
});

describe('stress universe', () => {
  const big = buildUniverse(5000);
  it('holds exactly 5,000 unique stocks with the default ones unchanged', () => {
    expect(big).toHaveLength(5000);
    expect(new Set(big.map((s) => s.symbol)).size).toBe(5000);
    expect(big.slice(0, buildUniverse().length)).toEqual(buildUniverse());
    expect(big.some((s) => s.symbol === 'NOPE')).toBe(false);
    for (const s of big) {
      expect(s.symbol).toMatch(SYMBOL_PATTERN);
      expect(s.referencePrice).toBeGreaterThan(0);
    }
  });
  it('is identical on every start', () => {
    expect(buildUniverse(5000)).toEqual(big);
  });
  it('keeps a generated stock the same whatever the count', () => {
    expect(buildUniverse(300)).toEqual(big.slice(0, 300));
  });
  it('gives a smaller universe the first stocks of the default one', () => {
    expect(buildUniverse(20)).toEqual(buildUniverse().slice(0, 20));
  });
});

describe('the 20,000-stock universe', () => {
  const universe = buildUniverse(UNIVERSE_SIZE);
  it('holds exactly 20,000 unique, well-formed stocks, the real ones first', () => {
    expect(universe).toHaveLength(20_000);
    expect(new Set(universe.map((s) => s.symbol)).size).toBe(20_000);
    expect(universe.some((s) => s.symbol === 'NOPE')).toBe(false);
    for (const s of universe) {
      expect(s.symbol).toMatch(SYMBOL_PATTERN);
      expect(s.name.length).toBeGreaterThan(0);
      expect(s.sector.length).toBeGreaterThan(0);
      expect(s.referencePrice).toBeGreaterThan(0);
    }
    expect(universe.slice(0, 151)).toEqual(buildUniverse());
    expect(universe.slice(0, 5000)).toEqual(buildUniverse(5000));
  });
  it('is identical on every build', () => {
    expect(buildUniverse(UNIVERSE_SIZE)).toEqual(universe);
  });
  it('refuses a size above 20,000', () => {
    expect(() => buildUniverse(20_001)).toThrow(/1 to 20,000/);
  });
});

describe('STOCK_COUNT', () => {
  it('defaults and accepts the range', () => {
    expect(parseStockCount(undefined)).toBe(buildUniverse().length);
    expect(parseStockCount('1')).toBe(1);
    expect(parseStockCount('5000')).toBe(5000);
    expect(parseStockCount('20000')).toBe(20_000);
    expect(parseStockCount('20')).toBe(20);
  });
  it.each(['0', '20001', 'abc', '', '2.5', '-3'])('rejects %j naming the range', (raw) => {
    expect(() => parseStockCount(raw)).toThrow(/1 to 20,000/);
  });
});

describe('market cap and average volume', () => {
  const stocks = buildUniverse(UNIVERSE_SIZE);
  const whole = (n: number) => Number.isInteger(n) && n > 0;

  it('every stock has whole figures above 0', () => {
    for (const s of stocks) {
      expect(whole(s.marketCap)).toBe(true);
      expect(whole(s.averageVolume)).toBe(true);
    }
  });
  it('the real stocks have plausible figures (AAPL above 1 trillion)', () => {
    const aapl = stocks.find((s) => s.symbol === 'AAPL');
    expect(aapl?.marketCap).toBeGreaterThan(1_000_000_000_000);
    for (const s of stocks.slice(0, 151)) expect(s.marketCap).toBeGreaterThan(10_000_000_000);
  });
  it('generated stocks stay within 0.5 to 50 billion dollars and spread', () => {
    const generated = stocks.slice(151);
    const caps = generated.map((s) => s.marketCap);
    expect(Math.min(...caps)).toBeGreaterThanOrEqual(500_000_000);
    expect(Math.max(...caps)).toBeLessThanOrEqual(50_000_000_000);
    expect(new Set(caps).size).toBeGreaterThan(500);
    const median = [...caps].sort((a, b) => a - b)[Math.floor(caps.length / 2)] as number;
    expect(median).toBeGreaterThan(1_500_000_000);
    expect(median).toBeLessThan(6_000_000_000);
  });
  it('are the same in every list size and unchanged in sector and price', () => {
    const small = buildUniverse(300);
    expect(stocks.slice(0, 300)).toEqual(small);
    expect(buildUniverse(UNIVERSE_SIZE)).toEqual(stocks);
  });
});
