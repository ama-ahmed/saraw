import { useEffect, useRef } from 'react';
import { useMarketHandle } from '@/market/market.tsx';
import type { MarketSocket } from '@/market/marketSocket.ts';

export const SUBSCRIPTION_THROTTLE_MS = 150;

export interface VisibleRange {
  first: number;
  last: number;
}

/** Rows to keep subscribed: the visible rows plus as many rows again above and below. */
export function windowFor(range: VisibleRange, length: number): { start: number; end: number } {
  const rows = range.last - range.first + 1;
  return {
    start: Math.max(0, range.first - rows),
    end: Math.min(length - 1, range.last + rows),
  };
}

/**
 * Keeps the socket subscribed to the rows near the screen, and nothing else, for one list.
 * Changes go through a throttle (first run at once, at most one per 150 ms, last always runs),
 * and only when the visible rows leave the current window or the order changes.
 */
export class SubscriptionWindow {
  private held = new Set<string>();
  private applied: { symbols: readonly string[]; start: number; end: number } | null = null;
  private symbols: readonly string[] = [];
  private range: VisibleRange | null = null;
  private cooling = false;
  private pending = false;
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor(
    private readonly socket: Pick<MarketSocket, 'retain' | 'release'>,
    private readonly throttleMs = SUBSCRIPTION_THROTTLE_MS,
  ) {}

  /** Tells the window what the list shows now. */
  update(symbols: readonly string[], range: VisibleRange | null): void {
    this.symbols = symbols;
    this.range = range;
    if (!this.needsChange()) return;
    if (this.cooling) {
      this.pending = true;
      return;
    }
    this.run();
  }

  dispose(): void {
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
    this.cooling = false;
    this.pending = false;
    for (const symbol of this.held) this.socket.release(symbol);
    this.held.clear();
    this.applied = null;
  }

  private needsChange(): boolean {
    const { range, applied } = this;
    if (!range || this.symbols.length === 0) return this.held.size > 0;
    if (!applied || applied.symbols !== this.symbols) return true;
    return range.first < applied.start || range.last > applied.end;
  }

  private run(): void {
    this.apply();
    this.cooling = true;
    this.timer = setTimeout(() => {
      this.timer = null;
      this.cooling = false;
      if (this.pending) {
        this.pending = false;
        if (this.needsChange()) this.run();
      }
    }, this.throttleMs);
  }

  private apply(): void {
    const { range, symbols } = this;
    const next = new Set<string>();
    if (range && symbols.length > 0) {
      const { start, end } = windowFor(range, symbols.length);
      for (let i = start; i <= end; i++) next.add(symbols[i] as string);
      this.applied = { symbols, start, end };
    } else {
      this.applied = null;
    }
    // One task: the socket turns these into one unsubscribe followed by one subscribe.
    for (const symbol of this.held) if (!next.has(symbol)) this.socket.release(symbol);
    for (const symbol of next) if (!this.held.has(symbol)) this.socket.retain(symbol);
    this.held = next;
  }
}

export function useSubscriptionWindow(
  symbols: readonly string[],
  range: VisibleRange | null,
): void {
  const { socket } = useMarketHandle();
  const windowRef = useRef<SubscriptionWindow | null>(null);
  const latest = useRef({ symbols, range });
  latest.current = { symbols, range };

  useEffect(() => {
    const subscriptions = new SubscriptionWindow(socket);
    windowRef.current = subscriptions;
    subscriptions.update(latest.current.symbols, latest.current.range);
    return () => {
      subscriptions.dispose();
      windowRef.current = null;
    };
  }, [socket]);

  const first = range?.first;
  const last = range?.last;
  useEffect(() => {
    windowRef.current?.update(
      symbols,
      first === undefined || last === undefined ? null : { first, last },
    );
  }, [symbols, first, last]);
}
