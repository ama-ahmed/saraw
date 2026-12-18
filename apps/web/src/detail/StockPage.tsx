import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { useLocation, useSearch } from 'wouter';
import { Button } from '@/components/ui/button.tsx';
import { Skeleton } from '@/components/ui/skeleton.tsx';
import { sectorStyle } from '@/list/sector.ts';
import { HistoryNotFoundError, type Range } from '@/market/protocol/history.ts';
import { type Stock, SYMBOL_PATTERN } from '@/market/protocol/schemas.ts';
import { type RangeFigures, StockNotFoundError } from '@/market/protocol/summary.ts';
import { BackLink } from '@/routing/BackLink.tsx';
import { GoToMarkets } from '@/routing/GoToMarkets.tsx';
import { ScreenHeading } from '@/routing/screen.tsx';
import { pageTitle } from '@/routing/titles.ts';
import { ConnectionBanner } from '@/screens/ConnectionBanner.tsx';
import { ConnectionChip } from '@/screens/Header.tsx';
import { WatchStar } from '@/watchlist/WatchStar.tsx';
import { CHART_HEADING_ID, ChartHeading } from './ChartHeading.tsx';
import { ChartSection } from './ChartSection.tsx';
import { preloadChart } from './chart/lazyChart.ts';
import { historyQuery } from './historyQuery.ts';
import { LiveTicks } from './LiveTicks.tsx';
import { PricePanel } from './PricePanel.tsx';
import { RangeCards, readRange } from './RangeCards.tsx';
import { resolveStock } from './resolveStock.ts';
import { cachedStock, summaryQuery } from './summaryQuery.ts';
import { withParam } from './withParam.ts';

const MAIN = 'mx-auto min-h-screen w-full max-w-[1320px] px-4 py-6 sm:px-8 sm:py-6';
const H1 =
  'text-[26px] leading-8 font-bold tracking-[-0.02em] break-words outline-none sm:text-[32px] sm:leading-[38px]';
/** The desk header's company name: the main heading, beside the symbol. */
const DESK_H1 = 'text-xl leading-7 font-medium text-muted-foreground break-words outline-none';

function TopRow({ withStatus }: { withStatus: boolean }) {
  return (
    <div className="flex flex-col items-start gap-2 sm:flex-row sm:items-center sm:justify-between sm:gap-6">
      <BackLink />
      {withStatus ? (
        <div className="flex flex-wrap items-center gap-2">
          <ConnectionChip />
        </div>
      ) : null}
    </div>
  );
}

/**
 * The desk's header, on one line from 640 px: back link, avatar, symbol, the company name (the
 * page's main heading), sector, connection chip and the watch star.
 */
function DeskHeader({ symbol, stock }: { symbol: string; stock: Stock | undefined }) {
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-3 border-b border-border pb-4">
      <BackLink />
      <span aria-hidden="true" className="hidden h-[22px] w-px bg-border sm:block" />
      <div className="flex min-w-0 flex-1 items-center gap-3 max-sm:basis-full max-sm:order-1">
        <span
          aria-hidden="true"
          className="flex size-9 shrink-0 items-center justify-center rounded-full text-[15px] font-bold"
          style={stock ? sectorStyle(stock.sector) : undefined}
        >
          {stock ? symbol.charAt(0) : <Skeleton className="size-9 rounded-full bg-skeleton" />}
        </span>
        <div className="flex min-w-0 flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
          <span className="text-xl leading-7 font-bold">{symbol}</span>
          <ScreenHeading className={DESK_H1}>
            {stock ? (
              stock.name
            ) : (
              <>
                <span className="sr-only">{symbol}</span>
                <Skeleton aria-hidden="true" className="h-6 w-48 max-w-full bg-skeleton" />
              </>
            )}
          </ScreenHeading>
          {stock ? (
            <span className="self-center rounded-full bg-primary/10 px-2.5 py-px text-xs leading-5 font-semibold text-primary">
              {stock.sector}
            </span>
          ) : (
            <Skeleton aria-hidden="true" className="h-5 w-24 self-center bg-skeleton" />
          )}
        </div>
      </div>
      <div className="ml-auto flex items-center gap-2">
        <ConnectionChip />
        {/* The star's place stays empty while the stock is not known. */}
        <div className="size-10 shrink-0" data-slot="watchlist-slot">
          {stock ? <WatchStar symbol={symbol} /> : null}
        </div>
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
  const client = useQueryClient();
  // The page never asks for the stock list: one stock's summary, and the selected history.
  // A symbol that could never be one asks the server nothing.
  const possible = SYMBOL_PATTERN.test(symbol);
  const summary = useQuery(summaryQuery(symbol, possible));
  const search = useSearch();
  const [, navigate] = useLocation();
  const { range, dirty } = readRange(search);

  // An unusable `range` is removed from the address (replacing the entry).
  useEffect(() => {
    if (!dirty) return;
    const rest = withParam(search, 'range', null);
    navigate(`/stocks/${encodeURIComponent(symbol)}${rest ? `?${rest}` : ''}`, { replace: true });
  }, [dirty, search, symbol, navigate]);

  const summaryNotFound = summary.error instanceof StockNotFoundError;
  // Both start together; a 404 from the summary stops the history.
  const history = useQuery(historyQuery(symbol, range, possible && !summaryNotFound));
  const view = resolveStock(symbol, {
    summary: summary.data?.stock,
    notFound: summaryNotFound || history.error instanceof HistoryNotFoundError,
    summaryFailed: summary.isError,
    cached: cachedStock(client, symbol),
  });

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
              onClick={() => void summary.refetch()}
              disabled={summary.isFetching}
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
      ranges={summary.data?.ranges}
      onRange={(next) => {
        navigate(`/stocks/${encodeURIComponent(symbol)}?${withParam(search, 'range', next)}`, {
          replace: true,
        });
      }}
    />
  );
}

function Ready({
  symbol,
  stock,
  range,
  history,
  ranges,
  onRange,
}: {
  symbol: string;
  stock: Stock | undefined;
  range: Range;
  history: React.ComponentProps<typeof ChartSection>['history'];
  /** Each range's figures from the summary, for the cards. */
  ranges: Partial<Record<Range, RangeFigures>> | undefined;
  onRange: (range: Range) => void;
}) {
  // The chart's code starts downloading with the page, next to the history requests.
  useEffect(preloadChart, []);
  return (
    <main className={MAIN}>
      <title>{pageTitle(stock ? `${symbol}, ${stock.name}` : symbol)}</title>
      <DeskHeader symbol={symbol} stock={stock} />
      <ConnectionBanner />
      {/*
        One column in reading order (price panel, range cards, chart, ticks); from 1,024 px a
        grid: cards over the chart on the left, the panel over the ticks on the right.
      */}
      <div
        className="mt-5 flex flex-col gap-4 lg:grid lg:grid-cols-[minmax(0,1fr)_360px] lg:grid-rows-[auto_auto_1fr] lg:items-start lg:gap-x-5 lg:gap-y-4"
        data-testid="desk"
      >
        <div className="lg:col-start-2 lg:row-span-2 lg:row-start-1" data-slot="price-panel">
          <PricePanel symbol={symbol} stock={stock} />
        </div>
        <div className="lg:col-start-1 lg:row-start-1" data-slot="range-cards">
          <RangeCards symbol={symbol} range={range} ranges={ranges} onChange={onRange} />
        </div>
        <section
          aria-labelledby={CHART_HEADING_ID}
          className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-4 lg:col-start-1 lg:row-span-2 lg:row-start-2"
          data-slot="chart-section"
        >
          <ChartHeading symbol={symbol} range={range} history={history} />
          <ChartSection
            symbol={symbol}
            name={stock?.name ?? symbol}
            range={range}
            history={history}
          />
        </section>
        <div className="lg:col-start-2 lg:row-start-3" data-slot="live-ticks">
          {stock ? <LiveTicks symbol={symbol} /> : null}
        </div>
      </div>
    </main>
  );
}
