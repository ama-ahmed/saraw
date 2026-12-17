import { useEffect, useState } from 'react';
import { Route, Router, Switch, useLocation, useSearch } from 'wouter';
import { TooltipProvider } from '@/components/ui/tooltip.tsx';
import { StockPage } from '@/detail/StockPage.tsx';
import { initRouting } from '@/routing/entries.ts';
import { useAppLocation } from '@/routing/location.ts';
import { AppBoundary } from '@/screens/AppBoundary.tsx';
import { Markets } from '@/screens/Markets.tsx';
import { NotFound } from '@/screens/NotFound.tsx';
import { Announcer } from '@/watchlist/announcer.tsx';

/** `/stocks/aapl` becomes `/stocks/AAPL` (replacing the entry, keeping the query). */
function StockRoute({ raw }: { raw: string }) {
  const symbol = raw.toUpperCase();
  const [, navigate] = useLocation();
  const search = useSearch();
  useEffect(() => {
    if (raw !== symbol)
      navigate(`/stocks/${symbol}${search ? `?${search}` : ''}`, { replace: true });
  }, [raw, symbol, search, navigate]);
  return raw === symbol ? <StockPage symbol={symbol} /> : null;
}

export function App() {
  useState(initRouting);
  return (
    <Router hook={useAppLocation}>
      <TooltipProvider>
        <AppBoundary>
          <Switch>
            <Route path="/">
              <Markets />
            </Route>
            <Route path="/stocks/:symbol">{(params) => <StockRoute raw={params.symbol} />}</Route>
            <Route>
              <NotFound />
            </Route>
          </Switch>
        </AppBoundary>
        <Announcer />
      </TooltipProvider>
    </Router>
  );
}
