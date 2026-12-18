import { SYMBOL_PATTERN } from '../protocol/index.ts';
import { type Figures, generatedFigures, realFigures } from './figures.ts';
import { REAL_STOCKS, SECTORS } from './stocks.ts';

export interface Stock {
  symbol: string;
  name: string;
  sector: string;
  /** Simulated previous close in USD (two decimals), fixed when the server starts. */
  referencePrice: number;
  /** Simulated market cap in US dollars (approximate for real stocks, seeded for generated ones). */
  marketCap: number;
  /** Simulated average daily volume in shares. */
  averageVolume: number;
}

export const MIN_STOCK_COUNT = 1;
export const MAX_STOCK_COUNT = 20_000;
/** The server always simulates this many stocks, whatever `STOCK_COUNT` says. */
export const UNIVERSE_SIZE = MAX_STOCK_COUNT;
/** Size of the default list when `STOCK_COUNT` is not set: the real stocks. */
export const DEFAULT_STOCK_COUNT = REAL_STOCKS.length;

/** Reads STOCK_COUNT. Unset gives the default universe; anything else must be an integer 1 to 20,000. */
export function parseStockCount(raw: string | undefined): number {
  if (raw === undefined) return DEFAULT_STOCK_COUNT;
  const count = /^\d+$/.test(raw.trim()) ? Number(raw.trim()) : Number.NaN;
  if (!Number.isInteger(count) || count < MIN_STOCK_COUNT || count > MAX_STOCK_COUNT) {
    throw new Error(
      `Invalid STOCK_COUNT "${raw}": use a whole number from ${MIN_STOCK_COUNT} to ${MAX_STOCK_COUNT.toLocaleString('en-US')}`,
    );
  }
  return count;
}

// Small seeded generator (mulberry32): the same sequence on every start.
function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const FIGURES_SEED = 20_241_218; // its own stream, so the figures never move a generated stock's sector or price
const GENERATOR_SEED = 5_000; // kept from the 5,000 universe, so its stocks stay the same
const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';

// 'Z' + four base-26 letters: five characters, so never `NOPE` (four) and never one of the
// real tickers (none is a five-letter symbol starting with Z; the set check below enforces it).
function generatedSymbol(n: number): string {
  let rest = n;
  let letters = '';
  for (let i = 0; i < 4; i++) {
    letters = LETTERS[rest % 26] + letters;
    rest = Math.floor(rest / 26);
  }
  return `Z${letters}`;
}

/**
 * Builds the first `count` stocks of the universe: the real stocks, then generated ones. The
 * server's own universe is `buildUniverse(UNIVERSE_SIZE)`; any smaller list is a prefix of it.
 */
export function buildUniverse(count: number = DEFAULT_STOCK_COUNT): Stock[] {
  if (!Number.isInteger(count) || count < MIN_STOCK_COUNT || count > MAX_STOCK_COUNT) {
    throw new Error(`Invalid stock count ${count}: use 1 to 20,000`);
  }
  const stocks: Stock[] = REAL_STOCKS.slice(0, count).map(
    ([symbol, name, sector, referencePrice]) => ({
      symbol,
      name,
      sector,
      referencePrice,
      ...(realFigures(symbol) as Figures),
    }),
  );
  if (count <= REAL_STOCKS.length) return stocks;

  const used = new Set(stocks.map((s) => s.symbol));
  for (const [symbol] of REAL_STOCKS) used.add(symbol);
  const random = seeded(GENERATOR_SEED);
  const figuresRandom = seeded(FIGURES_SEED);
  let n = 0;
  while (stocks.length < count) {
    const symbol = generatedSymbol(n++);
    // Draw the same numbers for every stock, so stock k is the same whatever `count` is.
    const sector = SECTORS[Math.floor(random() * SECTORS.length)] ?? 'Technology';
    const price = Math.round((5 + random() ** 2 * 495) * 100) / 100;
    // Three numbers per candidate, used or not, so stock k's figures do not depend on `count`.
    const figures = generatedFigures(figuresRandom(), figuresRandom(), figuresRandom(), price);
    if (used.has(symbol) || !SYMBOL_PATTERN.test(symbol)) continue;
    used.add(symbol);
    stocks.push({
      symbol,
      name: `Generated Holdings ${symbol}`,
      sector,
      referencePrice: price,
      ...figures,
    });
  }
  return stocks;
}
