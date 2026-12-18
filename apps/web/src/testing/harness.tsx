// Shared by the component tests: a market on a fake socket and a manual frame clock.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { FakeSocket } from '@/market/fakeSocket.ts';
import { type Market, MarketProvider } from '@/market/market.tsx';
import { MarketSocket } from '@/market/marketSocket.ts';
import { createDecodeStats } from '@/market/protocol/decode.ts';
import type { Stock } from '@/market/protocol/schemas.ts';
import { QuoteStore } from '@/market/quoteStore.ts';
import { type StorageLike, WatchlistStore } from '@/watchlist/store.ts';
import { WatchlistProvider } from '@/watchlist/watchlist.tsx';
import { memoryStorage } from './memoryStorage.ts';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

export function makeStocks(count: number): Stock[] {
  const sectors = ['Technology', 'Financials', 'Energy', 'Health Care'];
  return Array.from({ length: count }, (_, i) => ({
    symbol: i === 0 ? 'AAPL' : `S${String(i).padStart(4, '0')}`,
    name: i === 0 ? 'Apple Inc.' : `Company ${i}`,
    sector: sectors[i % sectors.length] as string,
  }));
}

export interface Harness {
  market: Market;
  watchlist: WatchlistStore;
  /** The storage behind `watchlist`, or null when the harness was made without one. */
  storage: StorageLike | null;
  root: Root;
  container: HTMLElement;
  queryClient: QueryClient;
  /** Runs the quote store's pending frame. */
  frame: () => void;
  setOnline: (online: boolean) => void;
  render: (ui: ReactNode) => Promise<void>;
  cleanup: () => void;
}

export function createHarness(
  options: {
    storage?: StorageLike | null;
    watchlist?: WatchlistStore;
    /** Defaults to the server's 100 so no `config` is sent; Markets tests pass the app's 20. */
    rowsPerTick?: number;
  } = {},
): Harness {
  FakeSocket.reset();
  let frames: Array<() => void> = [];
  let online = true;
  let networkListener: ((online: boolean) => void) | null = null;
  const store = new QuoteStore((cb) => {
    frames.push(cb);
    return () => {};
  });
  const socket = new MarketSocket({
    url: 'ws://test/ws?v=1',
    createSocket: (url) => new FakeSocket(url),
    onQuotes: (quotes, source) => store.apply(quotes, source),
    network: {
      isOnline: () => online,
      subscribe: (cb) => {
        networkListener = cb;
        return () => {};
      },
    },
    stats: createDecodeStats(),
    logger: { warn: () => {} },
    dev: false,
    random: () => 1,
    rowsPerTick: options.rowsPerTick ?? 100,
  });
  const market: Market = { socket, store };
  const storage = options.storage === undefined ? memoryStorage() : options.storage;
  const watchlist = options.watchlist ?? new WatchlistStore(storage);
  socket.start();
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  const queryClient = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity } } });
  return {
    market,
    watchlist,
    storage,
    root,
    container,
    queryClient,
    frame: () =>
      act(() => {
        for (const cb of frames.splice(0)) cb();
      }),
    setOnline: (value) => {
      online = value;
      act(() => networkListener?.(value));
    },
    render: async (ui) => {
      await act(async () => {
        root.render(
          <QueryClientProvider client={queryClient}>
            <MarketProvider market={market}>
              <WatchlistProvider store={watchlist}>{ui}</WatchlistProvider>
            </MarketProvider>
          </QueryClientProvider>,
        );
      });
    },
    cleanup: () => {
      act(() => root.unmount());
      container.remove();
      socket.dispose();
      watchlist.dispose();
      store.dispose();
      queryClient.clear();
      frames = [];
    },
  };
}

/** Sets an input's value the way a user typing would, so React sees the change. */
export function typeInto(input: HTMLInputElement, value: string): void {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
  act(() => {
    setter?.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

export function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

/** Waits (real timers) until `check` stops throwing. */
export async function waitFor<T>(check: () => T, timeoutMs = 3000): Promise<T> {
  const start = Date.now();
  for (;;) {
    try {
      return check();
    } catch (error) {
      if (Date.now() - start > timeoutMs) throw error;
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 20));
      });
    }
  }
}
