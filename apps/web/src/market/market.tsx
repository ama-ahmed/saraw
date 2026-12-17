import { createContext, type ReactNode, useContext, useMemo, useSyncExternalStore } from 'react';
import { socketUrl } from './address.ts';
import type { ConnectionState } from './marketSocket.ts';
import { MarketSocket } from './marketSocket.ts';
import type { Quote } from './protocol/schemas.ts';
import { QuoteStore } from './quoteStore.ts';

export interface Market {
  socket: MarketSocket;
  store: QuoteStore;
}

/** Creates the tab's one market (socket + quote store). Call once, outside React. */
export function createMarket(): Market {
  const store = new QuoteStore();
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

/** The latest quote of one symbol. Re-renders only when that symbol's quote changes. */
export function useQuote(symbol: string): Quote | undefined {
  const { socket, store } = useMarketContext();
  const subscribe = useMemo(
    () => (onChange: () => void) => {
      const unsubscribe = store.subscribe(symbol, onChange);
      socket.retain(symbol);
      return () => {
        unsubscribe();
        socket.release(symbol);
      };
    },
    [socket, store, symbol],
  );
  return useSyncExternalStore(subscribe, () => store.get(symbol), noQuote);
}

export function useConnectionState(): ConnectionState {
  const { socket } = useMarketContext();
  return useSyncExternalStore(socket.subscribeState, socket.getState);
}

/** Controls for the connection, without subscribing to any state. */
export function useMarket(): { setTickRate: (tickRate: number) => boolean } {
  const { socket } = useMarketContext();
  return useMemo(
    () => ({ setTickRate: (tickRate: number) => socket.setTickRate(tickRate) }),
    [socket],
  );
}
