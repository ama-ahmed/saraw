import { createContext, type ReactNode, useContext, useMemo, useSyncExternalStore } from 'react';
import { socketUrl } from './address.ts';
import type { ConnectionState, OfflineReason } from './marketSocket.ts';
import { MarketSocket } from './marketSocket.ts';
import type {
  BreadthMessage,
  Quote,
  RankBy,
  RankMessage,
  SummaryMessage,
} from './protocol/schemas.ts';
import { QuoteStore } from './quoteStore.ts';

export interface Market {
  socket: MarketSocket;
  store: QuoteStore;
}

/** Creates the tab's one market (socket + quote store). Call once, outside React. */
export function createMarket(): Market {
  // The store keeps a quote nobody reads while the socket still subscribes to it.
  const store = new QuoteStore(undefined, {
    isSubscribed: (symbol) => socket.hasConsumers(symbol),
  });
  const socket = new MarketSocket({
    url: socketUrl(import.meta.env.VITE_API_URL, window.location.origin),
    createSocket: (url) => new WebSocket(url),
    onQuotes: (quotes, source) => store.apply(quotes, source),
  });
  return { socket, store };
}

const MarketContext = createContext<Market | null>(null);

export function MarketProvider({ market, children }: { market: Market; children: ReactNode }) {
  return <MarketContext.Provider value={market}>{children}</MarketContext.Provider>;
}

function useMarketContext(): Market {
  const market = useContext(MarketContext);
  if (!market) throw new Error('MarketProvider is missing');
  return market;
}

const noQuote = (): undefined => undefined;

export interface UseQuoteOptions {
  /**
   * Whether this consumer counts for subscriptions (default true). With `false` it only reads
   * and follows the stored quote; whoever owns the subscriptions (the list's window) decides
   * what the server sends.
   */
  retain?: boolean;
}

/** The latest quote of one symbol. Re-renders only when that symbol's quote changes. */
export function useQuote(symbol: string, options: UseQuoteOptions = {}): Quote | undefined {
  const { socket, store } = useMarketContext();
  const retain = options.retain ?? true;
  const subscribe = useMemo(
    () => (onChange: () => void) => {
      const unsubscribe = store.subscribe(symbol, onChange);
      if (retain) socket.retain(symbol);
      return () => {
        unsubscribe();
        if (retain) socket.release(symbol);
      };
    },
    [socket, store, symbol, retain],
  );
  return useSyncExternalStore(subscribe, () => store.get(symbol), noQuote);
}

export function useConnectionState(): ConnectionState {
  const { socket } = useMarketContext();
  return useSyncExternalStore(socket.subscribeState, socket.getState);
}

/** Why the connection is `offline` (null in any other state). */
export function useOfflineReason(): OfflineReason | null {
  const { socket } = useMarketContext();
  return useSyncExternalStore(socket.subscribeState, socket.getOfflineReason);
}

/** The tick rate in effect (the app's choice, else the server's default, else null). */
export function useTickRate(): number | null {
  const { socket } = useMarketContext();
  return useSyncExternalStore(socket.subscribeTickRate, socket.getTickRate);
}

export function usePaused(): boolean {
  const { socket } = useMarketContext();
  return useSyncExternalStore(socket.subscribeSettings, socket.getPaused);
}

export function useRowsPerTick(): number {
  const { socket } = useMarketContext();
  return useSyncExternalStore(socket.subscribeSettings, socket.getRowsPerTick);
}

/** The latest market breadth for the current setting, or null before the first one. */
export function useBreadth(): BreadthMessage | null {
  const { socket } = useMarketContext();
  return useSyncExternalStore(socket.subscribeBreadth, socket.getBreadth);
}

/**
 * The latest `rank` (an order of symbols, never a price), or null. It changes at most about once
 * a second, and only while `rankCount` is above 0.
 */
export function useRank(): RankMessage | null {
  const { socket } = useMarketContext();
  return useSyncExternalStore(socket.subscribeRank, socket.getRank);
}

/**
 * The latest `summary` (sectors, movers, most active), or null. About once a second, and only
 * while the `summary` setting is above 0. Compare `count` with the list size before using it.
 */
export function useSummary(): SummaryMessage | null {
  const { socket } = useMarketContext();
  return useSyncExternalStore(socket.subscribeSummary, socket.getSummary);
}

export interface MarketControls {
  setTickRate: (tickRate: number) => boolean;
  setPaused: (paused: boolean) => boolean;
  setRowsPerTick: (rowsPerTick: number) => boolean;
  setBreadth: (breadth: number) => boolean;
  setRankBy: (rankBy: RankBy) => boolean;
  setRankCount: (rankCount: number) => boolean;
  setSummary: (summary: number) => boolean;
}

/** Controls for the connection, without subscribing to any state. */
export function useMarket(): MarketControls {
  const { socket } = useMarketContext();
  return useMemo(
    () => ({
      setTickRate: (tickRate) => socket.setTickRate(tickRate),
      setPaused: (paused) => socket.setPaused(paused),
      setRowsPerTick: (rowsPerTick) => socket.setRowsPerTick(rowsPerTick),
      setBreadth: (breadth) => socket.setBreadth(breadth),
      setRankBy: (rankBy) => socket.setRankBy(rankBy),
      setRankCount: (rankCount) => socket.setRankCount(rankCount),
      setSummary: (summary) => socket.setSummary(summary),
    }),
    [socket],
  );
}

/** Counters readable at any time; reading them renders nothing. */
export function useActivityCounters(): { messages: () => number; updates: () => number } {
  const { socket, store } = useMarketContext();
  return useMemo(
    () => ({ messages: socket.getMessageCount, updates: store.getUpdateCount }),
    [socket, store],
  );
}

/** The socket and store themselves, for the list's subscription window and the price flash. */
export function useMarketHandle(): Market {
  return useMarketContext();
}
