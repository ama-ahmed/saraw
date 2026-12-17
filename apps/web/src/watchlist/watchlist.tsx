import {
  createContext,
  type ReactNode,
  type RefObject,
  useCallback,
  useContext,
  useMemo,
  useSyncExternalStore,
} from 'react';
import { announce } from './announcer.tsx';
import type { Persistence, WatchlistStore } from './store.ts';

const WatchlistContext = createContext<WatchlistStore | null>(null);

export function WatchlistProvider({
  store,
  children,
}: {
  store: WatchlistStore;
  children: ReactNode;
}) {
  return <WatchlistContext.Provider value={store}>{children}</WatchlistContext.Provider>;
}

function useStore(): WatchlistStore {
  const store = useContext(WatchlistContext);
  if (!store) throw new Error('WatchlistProvider is missing');
  return store;
}

/** Whether one symbol is saved. Re-renders only when that symbol changes. */
export function useIsWatched(symbol: string): boolean {
  const store = useStore();
  const subscribe = useMemo(
    () => (onChange: () => void) => store.subscribe(symbol, onChange),
    [store, symbol],
  );
  return useSyncExternalStore(
    subscribe,
    () => store.has(symbol),
    () => false,
  );
}

const NO_SYMBOLS: readonly string[] = [];
const noSubscription = () => () => {};

/** Every saved symbol. Disabled, it subscribes to nothing and never re-renders its caller. */
export function useWatchlistSymbols(enabled: boolean): readonly string[] {
  const store = useStore();
  return useSyncExternalStore(
    enabled ? store.subscribeAny : noSubscription,
    enabled ? store.getSymbols : () => NO_SYMBOLS,
    () => NO_SYMBOLS,
  );
}

export function useWatchlistPersistence(): Persistence {
  const store = useStore();
  return useSyncExternalStore(store.subscribePersistence, store.getPersistence, () => 'saved');
}

/** Toggles a symbol and announces it. Stable for the store's life. */
export function useToggleWatch(): (symbol: string) => 'added' | 'removed' | null {
  const store = useStore();
  return useCallback(
    (symbol: string) => {
      const result = store.toggle(symbol);
      if (result) {
        announce(
          result === 'added'
            ? `${symbol} added to your watchlist.`
            : `${symbol} removed from your watchlist.`,
        );
      }
      return result;
    },
    [store],
  );
}

/**
 * Where a star in the Watchlist view leaves the symbol it is about to remove, so Markets can
 * move focus afterwards. `null` outside the Watchlist view.
 */
export const RemovalRequestContext = createContext<RefObject<string | null> | null>(null);
