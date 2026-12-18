import type { Quote, RankBy, SummaryData } from '../protocol/index.ts';
import { spark as sparkOf } from './history.ts';
import type { Stock } from './universe.ts';

export const PRICE_FLOOR = 0.01;
/** One step moves an unrounded price of $1.00 or more by at most this share of its value (the spec says 0.1 %). */
export const MAX_STEP = 0.001;
/**
 * Random push per move: uniform in [-PUSH, +PUSH]. Every stock moves at each of the 60 steps
 * per second, so the push is 0.05 % / sqrt(10): the volatility per second stays what it was
 * when a random tenth of the stocks moved with a push of 0.05 %.
 */
export const PUSH = 0.0005 / Math.sqrt(10);
/**
 * Share of the relative distance to the reference price that one move pulls back. Far below
 * the push, so prices wander freely and come back over many minutes (about 14 at 60 moves/s).
 * Ten times the moves, so a tenth of the former 0.0002 per move.
 */
export const PULL_RATE = 0.00002;

/** A simulated session lasts 6.5 hours: a stock trades about its average volume over that time. */
export const SESSION_MS = 6.5 * 3_600_000;

export interface SimulatorOptions {
  /** Returns a number in [0, 1). Injectable for tests. */
  random?: () => number;
  now?: () => number;
  /** Time between steps; about 60 steps per second by default. */
  stepMs?: number;
  /** Share of the symbols that move in one step. Default 1: every stock moves. For tests. */
  moveShare?: number;
}

const toCents = (price: number) => Math.round(price * 100);
/** A quote's `changePercent`: the change against the reference, rounded to two decimals. */
const percentOf = (diffCents: number, refCents: number) =>
  Math.round((diffCents / refCents) * 10_000) / 100;

/** Fast seeded PRNG (mulberry32): one 32-bit state, no allocation. Returns [0, 1). */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Simulates prices for a fixed universe. State lives in typed arrays indexed by the stock's
 * position. `version(i)` rises whenever the cent-rounded price changes, so a connection can
 * ask "newer than what I sent?" without events.
 */
export class Simulator {
  readonly stocks: readonly Stock[];
  readonly count: number;
  private readonly indexBySymbol = new Map<string, number>();
  private readonly raw: Float64Array;
  private readonly cents: Float64Array;
  private readonly refCents: Float64Array;
  private readonly refs: Float64Array;
  private readonly versions: Uint32Array;
  private readonly times: Float64Array;
  /** Lowest and highest cent price since the start (the reference price included). */
  private readonly lows: Float64Array;
  private readonly highs: Float64Array;
  /** Shares traded since the start, kept fractional so small steps add up; quotes floor it. */
  private readonly volumes: Float64Array;
  /** Shares one average step trades: averageVolume spread over the session's steps. */
  private readonly volumePerStep: Float64Array;
  /** Sector of each stock as an index into `sectorNames`. */
  private readonly sectorIds: Uint16Array;
  private readonly sectorNames: string[] = [];
  private readonly random: () => number;
  private readonly now: () => number;
  private readonly stepMs: number;
  private readonly moveShare: number;
  private timer: ReturnType<typeof setInterval> | undefined;
  /** Every stock's index in symbol order (UTF-16 code units), built on the first rank. */
  private symbolOrder: Int32Array | undefined;
  /** Ranks taken since the last step, by `${by}:${n}`: every connection asking shares one sort. */
  private readonly ranks = new Map<string, readonly string[]>();
  /** Position of each stock in symbol order, built with `symbolOrder`. */
  private symbolRank: Int32Array | undefined;
  /** Summaries taken since the last step, by `n`: every connection asking shares one pass. */
  private readonly summaries = new Map<number, SummaryData>();

  constructor(stocks: readonly Stock[], options: SimulatorOptions = {}) {
    this.stocks = stocks;
    this.count = stocks.length;
    this.random = options.random ?? mulberry32((Math.random() * 4294967296) >>> 0);
    this.now = options.now ?? Date.now;
    this.stepMs = options.stepMs ?? 1000 / 60;
    this.moveShare = options.moveShare ?? 1;
    this.raw = new Float64Array(this.count);
    this.cents = new Float64Array(this.count);
    this.refCents = new Float64Array(this.count);
    this.refs = new Float64Array(this.count);
    this.versions = new Uint32Array(this.count);
    this.times = new Float64Array(this.count);
    this.lows = new Float64Array(this.count);
    this.highs = new Float64Array(this.count);
    this.volumes = new Float64Array(this.count);
    this.volumePerStep = new Float64Array(this.count);
    this.sectorIds = new Uint16Array(this.count);
    const sectorIndex = new Map<string, number>();
    const stepsPerSession = SESSION_MS / this.stepMs;
    const start = this.now();
    stocks.forEach((stock, i) => {
      this.indexBySymbol.set(stock.symbol, i);
      this.raw[i] = stock.referencePrice;
      this.refs[i] = stock.referencePrice;
      this.cents[i] = toCents(stock.referencePrice);
      this.refCents[i] = toCents(stock.referencePrice);
      this.versions[i] = 1;
      this.times[i] = start;
      this.lows[i] = this.cents[i] as number;
      this.highs[i] = this.cents[i] as number;
      this.volumePerStep[i] = stock.averageVolume / stepsPerSession;
      let id = sectorIndex.get(stock.sector);
      if (id === undefined) {
        id = this.sectorNames.length;
        this.sectorNames.push(stock.sector);
        sectorIndex.set(stock.sector, id);
      }
      this.sectorIds[i] = id;
    });
  }

  indexOf(symbol: string): number | undefined {
    return this.indexBySymbol.get(symbol);
  }

  version(index: number): number {
    return this.versions[index] ?? 0;
  }

  /** Unrounded internal price, for tests. */
  exactPrice(index: number): number {
    return this.raw[index] ?? 0;
  }

  quote(index: number): Quote {
    const stock = this.stocks[index];
    if (!stock) throw new RangeError(`No stock at index ${index}`);
    const cents = this.cents[index] ?? 0;
    const ref = this.refCents[index] ?? 1;
    const diff = cents - ref;
    return {
      symbol: stock.symbol,
      price: cents / 100,
      change: diff / 100,
      changePercent: percentOf(diff, ref),
      ts: this.times[index] ?? 0,
      low: (this.lows[index] ?? 0) / 100,
      high: (this.highs[index] ?? 0) / 100,
      volume: Math.floor(this.volumes[index] ?? 0),
    };
  }

  /** The 32 points of the stock's day line: the 1D history shortened, the last the live price. */
  spark(index: number): number[] {
    const stock = this.stocks[index];
    if (!stock) throw new RangeError(`No stock at index ${index}`);
    return sparkOf(stock.symbol, (this.cents[index] ?? 0) / 100, this.now());
  }

  /**
   * The symbols of the first `n` stocks in ascending order of the value a quote would carry
   * (`price` and `change` in cents, `changePercent` rounded as in `quote`), ties in symbol
   * order. Taken once per `(by, n)` and step: later calls in the same step get the same array.
   */
  rank(by: RankBy, n: number): readonly string[] {
    const end = Math.max(0, Math.min(n, this.count));
    const key = `${by}:${end}`;
    const cached = this.ranks.get(key);
    if (cached) return cached;
    const values = new Float64Array(end);
    for (let i = 0; i < end; i++) {
      const cents = this.cents[i] as number;
      const ref = this.refCents[i] as number;
      values[i] =
        by === 'volume'
          ? Math.floor(this.volumes[i] as number)
          : by === 'price'
            ? cents
            : by === 'change'
              ? cents - ref
              : percentOf(cents - ref, ref);
    }
    // Start from symbol order: the sort is stable, so equal values stay in symbol order.
    const indices: number[] = [];
    for (const i of this.bySymbol()) if (i < end) indices.push(i);
    indices.sort((a, b) => (values[a] as number) - (values[b] as number));
    const symbols = indices.map((i) => (this.stocks[i] as Stock).symbol);
    this.ranks.set(key, symbols);
    return symbols;
  }

  private bySymbol(): Int32Array {
    if (!this.symbolOrder) {
      const order = Array.from({ length: this.count }, (_, i) => i);
      const symbol = (i: number) => (this.stocks[i] as Stock).symbol;
      order.sort((a, b) => (symbol(a) < symbol(b) ? -1 : symbol(a) > symbol(b) ? 1 : 0));
      this.symbolOrder = Int32Array.from(order);
      const rank = new Int32Array(this.count);
      this.symbolOrder.forEach((index, position) => {
        rank[index] = position;
      });
      this.symbolRank = rank;
    }
    return this.symbolOrder;
  }

  /** One step: every stock moves by a small relative amount. */
  step(): void {
    this.ranks.clear();
    this.summaries.clear();
    const now = this.now();
    const { count, raw, refs, cents: centsArr, versions, times, random, moveShare } = this;
    const { volumes, volumePerStep, lows, highs } = this;
    const partial = moveShare < 1;
    for (let i = 0; i < count; i++) {
      if (partial && random() >= moveShare) {
        volumes[i] = (volumes[i] as number) + (volumePerStep[i] as number) * 0.5;
        continue;
      }
      const price = raw[i] as number;
      // Random push in [-PUSH, +PUSH] plus a slight pull toward the reference price.
      const pull = (((refs[i] as number) - price) / price) * PULL_RATE;
      let delta = (random() * 2 - 1) * PUSH + pull;
      if (delta > MAX_STEP) delta = MAX_STEP;
      else if (delta < -MAX_STEP) delta = -MAX_STEP;
      // Volume: half an average step when the price does not move, up to 1.5 at a full push.
      volumes[i] =
        (volumes[i] as number) +
        (volumePerStep[i] as number) * (0.5 + Math.min(1, Math.abs(delta) / PUSH));
      let next = price * (1 + delta);
      if (next < PRICE_FLOOR) next = PRICE_FLOOR;
      raw[i] = next;
      let cents = Math.round(next * 100);
      if (cents < 1) cents = 1;
      if (cents !== centsArr[i]) {
        centsArr[i] = cents;
        if (cents < (lows[i] as number)) lows[i] = cents;
        else if (cents > (highs[i] as number)) highs[i] = cents;
        versions[i] = (versions[i] as number) + 1;
        if (now > (times[i] as number)) times[i] = now;
      }
    }
  }

  /**
   * Market breadth: of the first `n` stocks, how many are above, below and at their reference
   * price, by the `change` a quote would carry (cents against reference cents).
   */
  breadth(n: number): { advancing: number; declining: number; unchanged: number } {
    const end = Math.min(n, this.count);
    let advancing = 0;
    let declining = 0;
    for (let i = 0; i < end; i++) {
      const diff = (this.cents[i] ?? 0) - (this.refCents[i] ?? 0);
      if (diff > 0) advancing++;
      else if (diff < 0) declining++;
    }
    return { advancing, declining, unchanged: end - advancing - declining };
  }

  /**
   * Overview of the first `n` stocks, taken in one pass over typed arrays and kept until the
   * next step (every connection asking for the same `n` shares it). Values are the ones a quote
   * carries; ties are in symbol order (see docs/api/socket.md, `summary`).
   */
  summary(n: number): SummaryData {
    const end = Math.max(0, Math.min(n, this.count));
    const known = this.summaries.get(end);
    if (known) return known;
    this.bySymbol();
    const symbolRank = this.symbolRank as Int32Array;
    const sectorCount = this.sectorNames.length;
    const counts = new Int32Array(sectorCount);
    const advancing = new Int32Array(sectorCount);
    const declining = new Int32Array(sectorCount);
    const sums = new Float64Array(sectorCount); // sum of changePercent in hundredths (whole numbers)
    // Top lists as parallel small arrays, best first.
    const gain: number[] = [];
    const lose: number[] = [];
    const active: number[] = [];
    const pct = new Float64Array(end);
    const vol = new Float64Array(end);
    for (let i = 0; i < end; i++) {
      const ref = this.refCents[i] as number;
      const diff = (this.cents[i] as number) - ref;
      const sector = this.sectorIds[i] as number;
      const p = percentOf(diff, ref);
      const v = Math.floor(this.volumes[i] as number);
      pct[i] = p;
      vol[i] = v;
      counts[sector] = (counts[sector] as number) + 1;
      sums[sector] = (sums[sector] as number) + Math.round(p * 100);
      if (diff > 0) advancing[sector] = (advancing[sector] as number) + 1;
      else if (diff < 0) declining[sector] = (declining[sector] as number) + 1;
      if (p > 0)
        insertTop(gain, i, 3, (a, b) =>
          before(pct[a] as number, pct[b] as number, -1, a, b, symbolRank),
        );
      else if (p < 0)
        insertTop(lose, i, 3, (a, b) =>
          before(pct[a] as number, pct[b] as number, 1, a, b, symbolRank),
        );
      insertTop(active, i, 5, (a, b) =>
        before(vol[a] as number, vol[b] as number, -1, a, b, symbolRank),
      );
    }
    const stock = (i: number) => this.stocks[i] as Stock;
    const sectors = [];
    for (let s = 0; s < sectorCount; s++) {
      const c = counts[s] as number;
      if (c === 0) continue;
      sectors.push({
        sector: this.sectorNames[s] as string,
        count: c,
        advancing: advancing[s] as number,
        declining: declining[s] as number,
        changePercent: Math.round((sums[s] as number) / c) / 100,
      });
    }
    sectors.sort(
      (a, b) =>
        b.changePercent - a.changePercent ||
        (a.sector < b.sector ? -1 : a.sector > b.sector ? 1 : 0),
    );
    const result: SummaryData = {
      count: end,
      sectors,
      gainers: gain.map((i) => ({ symbol: stock(i).symbol, changePercent: pct[i] as number })),
      losers: lose.map((i) => ({ symbol: stock(i).symbol, changePercent: pct[i] as number })),
      mostActive: active.map((i) => ({
        symbol: stock(i).symbol,
        volume: vol[i] as number,
        averageVolume: stock(i).averageVolume,
      })),
    };
    this.summaries.set(end, result);
    return result;
  }

  start(): void {
    if (this.timer) return;
    this.timer = setInterval(() => this.step(), this.stepMs);
    this.timer.unref();
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = undefined;
  }
}

/** Does `a` come before `b`? Compares the values (`dir` -1: higher first, 1: lower first), then symbol order. */
function before(
  va: number,
  vb: number,
  dir: 1 | -1,
  a: number,
  b: number,
  symbolRank: Int32Array,
): boolean {
  if (va !== vb) return dir === 1 ? va < vb : va > vb;
  return (symbolRank[a] as number) < (symbolRank[b] as number);
}

/** Inserts `item` into the sorted `list` (best first) when it makes the first `max`. */
function insertTop(
  list: number[],
  item: number,
  max: number,
  isBefore: (a: number, b: number) => boolean,
): void {
  let position = list.length;
  while (position > 0 && isBefore(item, list[position - 1] as number)) position--;
  if (position >= max) return;
  list.splice(position, 0, item);
  if (list.length > max) list.pop();
}
