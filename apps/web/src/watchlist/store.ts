import { z } from 'zod';
import { SYMBOL_PATTERN } from '@/market/protocol/schemas.ts';

/** A later format gets a new key (`:v2`); this version never reads or writes another key. */
export const WATCHLIST_KEY = 'mini-trading-app:watchlist:v1';

export type StorageLike = Pick<Storage, 'getItem' | 'setItem'>;
export type Persistence = 'saved' | 'memory';

const Saved = z.object({ symbols: z.array(z.unknown()) });

const EMPTY: readonly string[] = Object.freeze([]);

/** What storage holds, checked: anything unusable is an empty list, bad entries are dropped. */
export function parseSaved(raw: string | null | undefined): string[] {
  if (raw === null || raw === undefined) return [];
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    return [];
  }
  const parsed = Saved.safeParse(json);
  if (!parsed.success) return [];
  const seen = new Set<string>();
  for (const entry of parsed.data.symbols) {
    if (typeof entry === 'string' && SYMBOL_PATTERN.test(entry)) seen.add(entry);
  }
  return [...seen];
}

type Listener = () => void;

/**
 * The saved symbols, outside React. Symbols stay in the order added, including ones the stock
 * list does not hold. Listeners exist per symbol, for any change, and for persistence.
 */
export class WatchlistStore {
  private symbols: readonly string[] = EMPTY;
  private set = new Set<string>();
  private persistence: Persistence;
  private bySymbol = new Map<string, Set<Listener>>();
  private anyChange = new Set<Listener>();
  private persistenceListeners = new Set<Listener>();

  constructor(
    private readonly storage: StorageLike | null,
    private readonly target: EventTarget | null = typeof window === 'undefined' ? null : window,
  ) {
    this.persistence = storage ? 'saved' : 'memory';
    if (storage) {
      try {
        this.setAll(parseSaved(storage.getItem(WATCHLIST_KEY)));
      } catch {
        this.persistence = 'memory';
      }
    }
    target?.addEventListener('storage', this.onStorage);
  }

  dispose(): void {
    this.target?.removeEventListener('storage', this.onStorage);
  }

  has = (symbol: string): boolean => this.set.has(symbol);
  getSymbols = (): readonly string[] => this.symbols;
  getPersistence = (): Persistence => this.persistence;

  subscribe(symbol: string, listener: Listener): () => void {
    let listeners = this.bySymbol.get(symbol);
    if (!listeners) {
      listeners = new Set();
      this.bySymbol.set(symbol, listeners);
    }
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
      if (listeners.size === 0 && this.bySymbol.get(symbol) === listeners) {
        this.bySymbol.delete(symbol);
      }
    };
  }

  subscribeAny = (listener: Listener): (() => void) => {
    this.anyChange.add(listener);
    return () => this.anyChange.delete(listener);
  };

  subscribePersistence = (listener: Listener): (() => void) => {
    this.persistenceListeners.add(listener);
    return () => this.persistenceListeners.delete(listener);
  };

  /** Adds or removes a symbol. Returns what happened, or null for a text that is no symbol. */
  toggle(symbol: string): 'added' | 'removed' | null {
    if (!SYMBOL_PATTERN.test(symbol)) return null;
    const removing = this.set.has(symbol);
    this.symbols = removing ? this.symbols.filter((s) => s !== symbol) : [...this.symbols, symbol];
    if (removing) this.set.delete(symbol);
    else this.set.add(symbol);
    this.write();
    this.notify([symbol]);
    return removing ? 'removed' : 'added';
  }

  private setAll(next: readonly string[]): string[] {
    const before = this.set;
    const after = new Set(next);
    const changed: string[] = [];
    for (const s of before) if (!after.has(s)) changed.push(s);
    for (const s of after) if (!before.has(s)) changed.push(s);
    this.symbols = next.length === 0 ? EMPTY : next;
    this.set = after;
    return changed;
  }

  private write(): void {
    let next: Persistence = 'memory';
    if (this.storage) {
      try {
        this.storage.setItem(WATCHLIST_KEY, JSON.stringify({ symbols: this.symbols }));
        next = 'saved';
      } catch {
        next = 'memory';
      }
    }
    if (next === this.persistence) return;
    this.persistence = next;
    for (const listener of [...this.persistenceListeners]) listener();
  }

  private notify(changed: readonly string[]): void {
    for (const symbol of changed) {
      const listeners = this.bySymbol.get(symbol);
      if (listeners) for (const listener of [...listeners]) listener();
    }
    for (const listener of [...this.anyChange]) listener();
  }

  /** Another tab changed storage: take its value (checked), tell only what changed. */
  private onStorage = (event: Event): void => {
    const { key, newValue, storageArea } = event as StorageEvent;
    if (key !== null && key !== WATCHLIST_KEY) return;
    if (storageArea && this.storage && storageArea !== this.storage) return;
    const changed = this.setAll(parseSaved(key === null ? null : newValue));
    if (changed.length > 0) this.notify(changed);
  };
}
