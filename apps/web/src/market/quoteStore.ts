import type { Quote } from './protocol/schemas.ts';

/** `snapshot` quotes always replace; `quotes` are ignored when older than what is held. */
export type QuoteSource = 'snapshot' | 'quotes';

export type FrameScheduler = (callback: () => void) => () => void;

export const browserFrameScheduler: FrameScheduler = (callback) => {
  const id = requestAnimationFrame(callback);
  return () => cancelAnimationFrame(id);
};

/** How long a quote nobody reads or subscribes to is kept (live-quotes spec). */
export const FORGET_AFTER_MS = 30_000;

export interface QuoteStoreOptions {
  /** Whether the socket still holds (or waits for) a subscription to the symbol. */
  isSubscribed?: (symbol: string) => boolean;
  forgetAfterMs?: number;
  now?: () => number;
}

/**
 * Live quotes outside React. Incoming quotes wait in a latest-value map and are committed
 * once per frame; only listeners of symbols that really changed are called. A quote nobody
 * reads and nothing subscribes to is forgotten after `forgetAfterMs`, so the store holds what
 * the page uses, not every stock it ever saw.
 */
export class QuoteStore {
  private committed = new Map<string, Quote>();
  private pending = new Map<string, Quote>();
  private listeners = new Map<string, Set<() => void>>();
  private cancelFrame: (() => void) | null = null;
  private updates = 0;
  /** Symbols with a stored quote and no listener, and since when. */
  private idleSince = new Map<string, number>();
  private forgetTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly isSubscribed: (symbol: string) => boolean;
  private readonly forgetAfterMs: number;
  private readonly now: () => number;

  constructor(
    private readonly schedule: FrameScheduler = browserFrameScheduler,
    options: QuoteStoreOptions = {},
  ) {
    this.isSubscribed = options.isSubscribed ?? (() => false);
    this.forgetAfterMs = options.forgetAfterMs ?? FORGET_AFTER_MS;
    this.now = options.now ?? (() => Date.now());
  }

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
    this.idleSince.delete(symbol);
    return () => {
      set.delete(listener);
      if (set.size === 0 && this.listeners.get(symbol) === set) {
        this.listeners.delete(symbol);
        if (this.committed.has(symbol)) this.markIdle(symbol);
      }
    };
  }

  /** Whether a quote is stored for the symbol (for tests and diagnostics). */
  has = (symbol: string): boolean => this.committed.has(symbol);

  dispose(): void {
    this.cancelFrame?.();
    this.cancelFrame = null;
    this.pending.clear();
    this.listeners.clear();
    if (this.forgetTimer !== null) clearTimeout(this.forgetTimer);
    this.forgetTimer = null;
    this.idleSince.clear();
  }

  private markIdle(symbol: string): void {
    if (this.idleSince.has(symbol)) return;
    this.idleSince.set(symbol, this.now());
    this.armForget();
  }

  /** One timer, armed only while some symbol is idle, set for the earliest one due. */
  private armForget(): void {
    if (this.forgetTimer !== null || this.idleSince.size === 0) return;
    let earliest = Number.POSITIVE_INFINITY;
    for (const since of this.idleSince.values()) earliest = Math.min(earliest, since);
    const delay = Math.max(0, earliest + this.forgetAfterMs - this.now());
    this.forgetTimer = setTimeout(() => this.forgetIdle(), delay);
  }

  private forgetIdle(): void {
    this.forgetTimer = null;
    const now = this.now();
    for (const [symbol, since] of this.idleSince) {
      if (this.listeners.has(symbol)) {
        this.idleSince.delete(symbol);
      } else if (now - since >= this.forgetAfterMs) {
        if (this.isSubscribed(symbol)) {
          // Still subscribed (a row near the screen): keep it, and count again from now.
          this.idleSince.set(symbol, now);
        } else {
          this.committed.delete(symbol);
          this.idleSince.delete(symbol);
        }
      }
    }
    this.armForget();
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
      } else {
        this.markIdle(symbol);
      }
    }
    for (const set of toNotify) for (const listener of [...set]) listener();
  }
}
