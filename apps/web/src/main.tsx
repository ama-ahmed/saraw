import { PersistQueryClientProvider } from '@tanstack/react-query-persist-client';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App.tsx';
import './index.css';
import { createMarket, MarketProvider } from './market/market.tsx';
import {
  createPersistOptions,
  createQueryClient,
  refetchAfterRestore,
} from './stocks/stocksQuery.ts';

const root = document.getElementById('root');
if (!root) throw new Error('Missing #root element');

const market = createMarket();
market.socket.start();

const queryClient = createQueryClient();
const persistOptions = createPersistOptions(window.localStorage, __APP_VERSION__);

createRoot(root).render(
  <StrictMode>
    <PersistQueryClientProvider
      client={queryClient}
      persistOptions={persistOptions}
      onSuccess={() => refetchAfterRestore(queryClient)}
    >
      <MarketProvider market={market}>
        <App />
      </MarketProvider>
    </PersistQueryClientProvider>
  </StrictMode>,
);
