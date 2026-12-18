import type { Quote } from './protocol/schemas.ts';

/** `snapshot` quotes always replace; `quotes` are ignored when older than what is held. */
export type QuoteSource = 'snapshot' | 'quotes';

export type FrameScheduler = (callback: () => void) => () => void;

export const browserFrameScheduler: FrameScheduler = (callback) => {
  const id = requestAnimationFrame(callback);
  return () => cancelAnimationFrame(id);
};

/**
 * Live quotes outside React. Incoming quotes wait in a latest-value map and are committed
 * once per frame; only listeners of symbols that really changed are called.
 */
export class QuoteStore {
  private committed = new Map<string, Quote>();
  private pending = new Map<string, Quote>();
  private listeners = new Map<string, Set<() => void>>();
  private cancelFrame: (() => void) | null = null;
  private updates = 0;

  constructor(private readonly schedule: FrameScheduler = browserFrameScheduler) {}

  apply(quotes: readonly Quote[], source: QuoteSource): void {
    let added = false;
    for (const quote of quotes) {
      if (source === 'quotes') {
        const known = this.pending.get(quote.symbol) ?? this.committed.get(quote.symbol);
        if (known && quote.ts < known.ts) continue;
      }
      // The spark comes with a snapshot only; later quotes keep the last one of the symbol.
      if (quote.spark === undefined) {
        const known = this.pending.get(quote.symbol) ?? this.committed.get(quote.symbol);
        if (known?.spark) quote.spark = known.spark;
      }
      this.pending.set(quote.symbol, quote);
      added = true;
    }
    if (added && !this.cancelFrame) {
      this.cancelFrame = this.schedule(() => this.flush());
    }
  }

  /** Symbols whose consumers were notified of a new quote, once per symbol per frame. */
  getUpdateCount = (): number => this.updates;

  get = (symbol: string): Quote | undefined => this.committed.get(symbol);

  subscribe(symbol: string, listener: () => void): () => void {
    let set = this.listeners.get(symbol);
    if (!set) {
      set = new Set();
      this.listeners.set(symbol, set);
    }
    set.add(listener);
    return () => {
      set.delete(listener);
      if (set.size === 0 && this.listeners.get(symbol) === set) this.listeners.delete(symbol);
    };
  }

  dispose(): void {
    this.cancelFrame?.();
    this.cancelFrame = null;
    this.pending.clear();
    this.listeners.clear();
  }

  private flush(): void {
    this.cancelFrame = null;
    const batch = this.pending;
    this.pending = new Map();
    const toNotify: Array<Set<() => void>> = [];
    for (const [symbol, quote] of batch) {
      const old = this.committed.get(symbol);
      if (
        old &&
        old.ts === quote.ts &&
        old.price === quote.price &&
        old.change === quote.change &&
        old.changePercent === quote.changePercent &&
        old.low === quote.low &&
        old.high === quote.high &&
        old.volume === quote.volume &&
        old.spark === quote.spark
      ) {
        continue;
      }
      this.committed.set(symbol, quote);
      const set = this.listeners.get(symbol);
      if (set) {
        toNotify.push(set);
        this.updates++;
      }
    }
    for (const set of toNotify) for (const listener of [...set]) listener();
  }
}
