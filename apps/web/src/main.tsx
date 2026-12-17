import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App.tsx';
import './index.css';
import { createMarket, MarketProvider } from './market/market.tsx';

const root = document.getElementById('root');
if (!root) throw new Error('Missing #root element');

const market = createMarket();
market.socket.start();

createRoot(root).render(
  <StrictMode>
    <MarketProvider market={market}>
      <App />
    </MarketProvider>
  </StrictMode>,
);
