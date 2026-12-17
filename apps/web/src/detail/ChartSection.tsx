import type { UseQueryResult } from '@tanstack/react-query';
import { Suspense, useMemo, useState } from 'react';
import type { History, Range } from '@/market/protocol/history.ts';
import { ChartBoundary } from './ChartBoundary.tsx';
import { ChartCard, ChartMessage, ChartPlaceholder } from './ChartStates.tsx';
import { currentChart, importKeepsFailing, renewChart } from './chart/lazyChart.ts';
import { summarize } from './summary.ts';

/** Text alternative: built from the loaded points, so it follows the range and never a tick. */
function Caption({ name, history }: { name: string; history: History }) {
  const text = useMemo(
    () => summarize(name, history.range, history.points),
    [name, history.range, history.points],
  );
  return <figcaption className="sr-only">{text}</figcaption>;
}

/** The credit line's box: 8 px above, 16 px high. The fallback keeps the same box, empty. */
const CREDIT_BLOCK = 'mt-2 h-4';

function Credit() {
  return (
    <p className={`${CREDIT_BLOCK} text-right text-xs leading-4 text-muted-foreground`}>
      <a
        href="https://www.tradingview.com/"
        target="_blank"
        rel="noreferrer noopener"
        className="underline-offset-2 hover:underline"
      >
        Chart by TradingView
      </a>
    </p>
  );
}

function Chart({ symbol, name, history }: { symbol: string; name: string; history: History }) {
  const [Component, setComponent] = useState(currentChart);
  const retry = () => {
    // Some browsers keep a failed import for good: after one new attempt that failed too, load
    // the page again. A draw error is not an import failure and is always retried in place.
    if (importKeepsFailing()) {
      window.location.reload();
      return;
    }
    setComponent(() => renewChart());
  };
  return (
    <ChartBoundary onRetry={retry}>
      <figure className="m-0">
        <Caption name={name} history={history} />
        {/* The credit is inside the Suspense: shown with the chart, not while its code loads. */}
        <Suspense
          fallback={
            <>
              <ChartCard>
                <ChartPlaceholder />
              </ChartCard>
              <div aria-hidden="true" className={CREDIT_BLOCK} data-testid="credit-space" />
            </>
          }
        >
          <ChartCard>
            <Component symbol={symbol} history={history} />
          </ChartCard>
          <Credit />
        </Suspense>
      </figure>
    </ChartBoundary>
  );
}

export interface ChartSectionProps {
  symbol: string;
  /** The company name, once known. */
  name: string;
  range: Range;
  history: UseQueryResult<History>;
}

/** The chart area of the stock page: placeholder, chart, or the message for what went wrong. */
export function ChartSection({ symbol, name, range, history }: ChartSectionProps) {
  const { data, isError, isPending, fetchStatus } = history;
  let content: React.ReactNode;
  if (data && data.range === range) {
    content = <Chart symbol={symbol} name={name} history={data} />;
  } else if (isError) {
    content = (
      <ChartMessage
        title="Couldn't load the price history"
        action={{
          label: 'Try again',
          onClick: () => void history.refetch(),
          disabled: history.isFetching,
        }}
      >
        The server didn't answer. Check that it's running, then try again.
      </ChartMessage>
    );
  } else if (isPending && fetchStatus === 'paused') {
    content = (
      <ChartMessage icon="offline">
        You're offline. The chart will load when your connection is back.
      </ChartMessage>
    );
  } else {
    content = (
      <ChartCard busy>
        <ChartPlaceholder />
      </ChartCard>
    );
  }
  return <div data-range={range}>{content}</div>;
}
