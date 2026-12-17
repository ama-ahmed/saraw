import { useQuery } from '@tanstack/react-query';
import { useEffect } from 'react';
import { useLocation, useSearch } from 'wouter';
import { Button } from '@/components/ui/button.tsx';
import { Skeleton } from '@/components/ui/skeleton.tsx';
import { sectorStyle } from '@/list/sector.ts';
import { HistoryNotFoundError, type Range } from '@/market/protocol/history.ts';
import type { Stock } from '@/market/protocol/schemas.ts';
import { BackLink } from '@/routing/BackLink.tsx';
import { GoToMarkets } from '@/routing/GoToMarkets.tsx';
import { ScreenHeading } from '@/routing/screen.tsx';
import { pageTitle } from '@/routing/titles.ts';
import { ConnectionBanner } from '@/screens/ConnectionBanner.tsx';
import { ConnectionChip, SimulatedPricesBadge } from '@/screens/Header.tsx';
import { useStocks } from '@/stocks/useStocks.ts';
import { WatchStar } from '@/watchlist/WatchStar.tsx';
import { ChartSection } from './ChartSection.tsx';
import { preloadChart } from './chart/lazyChart.ts';
import { historyQuery } from './historyQuery.ts';
import { LivePrice, PriceBlockEmpty } from './LivePrice.tsx';
import { RangeTabs, readRange } from './RangeTabs.tsx';
import { APP_STARTED_AT, resolveStock } from './resolveStock.ts';

const MAIN = 'mx-auto min-h-screen w-full max-w-[1120px] px-4 py-6 sm:px-8 sm:py-8';
const H1 =
  'text-[26px] leading-8 font-bold tracking-[-0.02em] break-words outline-none sm:text-[32px] sm:leading-[38px]';

function TopRow({ withStatus }: { withStatus: boolean }) {
  return (
    <div className="flex flex-col items-start gap-2 sm:flex-row sm:items-center sm:justify-between sm:gap-6">
      <BackLink />
      {withStatus ? (
        <div className="flex flex-wrap items-center gap-2">
          <SimulatedPricesBadge />
          <ConnectionChip />
        </div>
      ) : null}
    </div>
  );
}

function TitleRow({ symbol, stock }: { symbol: string; stock: Stock | undefined }) {
  return (
    <div className="mt-6 flex items-center gap-4">
      <span
        aria-hidden="true"
        className="flex size-12 shrink-0 items-center justify-center rounded-full text-xl font-bold"
        style={stock ? sectorStyle(stock.sector) : undefined}
      >
        {stock ? symbol.charAt(0) : <Skeleton className="size-12 rounded-full bg-skeleton" />}
      </span>
      <div className="min-w-0 flex-1">
        <ScreenHeading className={H1}>
          {stock ? (
            stock.name
          ) : (
            <>
              <span className="sr-only">{symbol}</span>
              <Skeleton aria-hidden="true" className="h-8 w-56 max-w-full bg-skeleton" />
            </>
          )}
        </ScreenHeading>
        <div className="mt-1 flex flex-wrap items-center gap-x-3">
          <span className="text-[15px] leading-5 font-[650]">{symbol}</span>
          {stock ? (
            <span className="text-sm leading-5 text-muted-foreground">{stock.sector}</span>
          ) : (
            <Skeleton aria-hidden="true" className="h-4 w-24 bg-skeleton" />
          )}
        </div>
      </div>
      {/* The star's place stays empty while the stock is not known. */}
      <div className="size-10 shrink-0" data-slot="watchlist-slot">
        {stock ? <WatchStar symbol={symbol} /> : null}
      </div>
    </div>
  );
}

function Notice({
  title,
  children,
  action,
}: {
  title: string;
  children: string;
  action: React.ReactNode;
}) {
  return (
    <div className="mt-10 flex flex-col items-start gap-3">
      <ScreenHeading className={H1}>{title}</ScreenHeading>
      <p className="text-[15px] leading-[22px] text-muted-foreground">{children}</p>
      {action}
    </div>
  );
}

/** The page of one stock. Reads the list and the history; prices are read by the leaves. */
export function StockPage({ symbol }: { symbol: string }) {
  const stocks = useStocks();
  const search = useSearch();
  const [, navigate] = useLocation();
  const { range, dirty } = readRange(search);

  // An unusable `range` is removed from the address (replacing the entry).
  useEffect(() => {
    if (!dirty) return;
    const params = new URLSearchParams(search);
    params.delete('range');
    const rest = params.toString();
    navigate(`/stocks/${encodeURIComponent(symbol)}${rest ? `?${rest}` : ''}`, { replace: true });
  }, [dirty, search, symbol, navigate]);

  const list = {
    data: stocks.data,
    dataUpdatedAt: stocks.dataUpdatedAt,
    isError: stocks.isError,
  };
  const listSaysUnknown = resolveStock(symbol, list, false, APP_STARTED_AT).kind === 'unknown';
  const history = useQuery(historyQuery(symbol, range, !listSaysUnknown));
  const view = resolveStock(
    symbol,
    list,
    history.error instanceof HistoryNotFoundError,
    APP_STARTED_AT,
  );

  if (view.kind === 'unknown') {
    return (
      <main className={MAIN}>
        <title>{pageTitle(symbol)}</title>
        <TopRow withStatus={false} />
        <Notice title={`No stock called ${symbol}`} action={<GoToMarkets />}>
          Check the symbol, or find the stock in Markets.
        </Notice>
      </main>
    );
  }
  if (view.kind === 'failed') {
    return (
      <main className={MAIN}>
        <title>{pageTitle(symbol)}</title>
        <TopRow withStatus={false} />
        <Notice
          title="Couldn't load this stock"
          action={
            <Button
              type="button"
              onClick={() => void stocks.refetch()}
              disabled={stocks.isFetching}
              className="h-10 px-4 text-sm font-semibold"
            >
              Try again
            </Button>
          }
        >
          The server didn't answer. Check that it's running, then try again.
        </Notice>
      </main>
    );
  }
  const stock = view.kind === 'known' ? view.stock : undefined;
  return (
    <Ready
      symbol={symbol}
      stock={stock}
      range={range}
      history={history}
      onRange={(next) => {
        const params = new URLSearchParams(search);
        params.set('range', next);
        navigate(`/stocks/${encodeURIComponent(symbol)}?${params.toString()}`, { replace: true });
      }}
    />
  );
}

function Ready({
  symbol,
  stock,
  range,
  history,
  onRange,
}: {
  symbol: string;
  stock: Stock | undefined;
  range: Range;
  history: React.ComponentProps<typeof ChartSection>['history'];
  onRange: (range: Range) => void;
}) {
  // The chart's code starts downloading with the page, next to the history request.
  useEffect(preloadChart, []);
  return (
    <main className={MAIN}>
      <title>{pageTitle(stock ? `${symbol}, ${stock.name}` : symbol)}</title>
      <TopRow withStatus />
      <ConnectionBanner />
      <TitleRow symbol={symbol} stock={stock} />
      {stock ? <LivePrice symbol={symbol} /> : <PriceBlockEmpty />}
      <RangeTabs range={range} onChange={onRange} />
      <div className="mt-4">
        <ChartSection
          symbol={symbol}
          name={stock?.name ?? symbol}
          range={range}
          history={history}
        />
      </div>
    </main>
  );
}
