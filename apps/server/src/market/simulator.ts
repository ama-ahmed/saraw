import type { Quote } from '../protocol/index.ts';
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
  private readonly versions: Uint32Array;
  private readonly times: Float64Array;
  private readonly random: () => number;
  private readonly now: () => number;
  private readonly stepMs: number;
  private readonly moveShare: number;
  private timer: ReturnType<typeof setInterval> | undefined;

  constructor(stocks: readonly Stock[], options: SimulatorOptions = {}) {
    this.stocks = stocks;
    this.count = stocks.length;
    this.random = options.random ?? Math.random;
    this.now = options.now ?? Date.now;
    this.stepMs = options.stepMs ?? 1000 / 60;
    this.moveShare = options.moveShare ?? 1;
    this.raw = new Float64Array(this.count);
    this.cents = new Float64Array(this.count);
    this.refCents = new Float64Array(this.count);
    this.versions = new Uint32Array(this.count);
    this.times = new Float64Array(this.count);
    const start = this.now();
    stocks.forEach((stock, i) => {
      this.indexBySymbol.set(stock.symbol, i);
      this.raw[i] = stock.referencePrice;
      this.cents[i] = toCents(stock.referencePrice);
      this.refCents[i] = toCents(stock.referencePrice);
      this.versions[i] = 1;
      this.times[i] = start;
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
      changePercent: Math.round((diff / ref) * 10_000) / 100,
      ts: this.times[index] ?? 0,
    };
  }

  /** One step: every stock moves by a small relative amount. */
  step(): void {
    const now = this.now();
    for (let i = 0; i < this.count; i++) {
      if (this.moveShare < 1 && this.random() >= this.moveShare) continue;
      const price = this.raw[i] ?? PRICE_FLOOR;
      const ref = this.stocks[i]?.referencePrice ?? price;
      // Random push in [-0.05 %, +0.05 %] plus a slight pull toward the reference price.
      const pull = ((ref - price) / price) * PULL_RATE;
      const delta = (this.random() * 2 - 1) * PUSH + pull;
      const next = Math.max(
        PRICE_FLOOR,
        price * (1 + Math.max(-MAX_STEP, Math.min(MAX_STEP, delta))),
      );
      this.raw[i] = next;
      const cents = Math.max(1, toCents(next));
      if (cents !== this.cents[i]) {
        this.cents[i] = cents;
        this.versions[i] = (this.versions[i] ?? 0) + 1;
        this.times[i] = Math.max(this.times[i] ?? 0, now);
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
