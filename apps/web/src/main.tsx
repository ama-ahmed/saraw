import { PersistQueryClientProvider } from '@tanstack/react-query-persist-client';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App.tsx';
import './index.css';
import { createMarket, MarketProvider } from './market/market.tsx';
import { initRouting } from './routing/entries.ts';
import {
  createPersistOptions,
  createQueryClient,
  refetchAfterRestore,
} from './stocks/stocksQuery.ts';
import { WatchlistStore } from './watchlist/store.ts';
import { WatchlistProvider } from './watchlist/watchlist.tsx';

const root = document.getElementById('root');
if (!root) throw new Error('Missing #root element');

initRouting();
const market = createMarket();
market.socket.start();

const queryClient = createQueryClient();
let storage: Storage | undefined;
try {
  storage = window.localStorage;
} catch {
  storage = undefined; // blocked site data: run without the persisted cache
}
const watchlist = new WatchlistStore(storage ?? null);
const persistOptions = createPersistOptions(storage, __APP_VERSION__);

createRoot(root).render(
  <StrictMode>
    <PersistQueryClientProvider
      client={queryClient}
      persistOptions={persistOptions}
      onSuccess={() => refetchAfterRestore(queryClient)}
    >
      <MarketProvider market={market}>
        <WatchlistProvider store={watchlist}>
          <App />
        </WatchlistProvider>
      </MarketProvider>
    </PersistQueryClientProvider>
  </StrictMode>,
);
