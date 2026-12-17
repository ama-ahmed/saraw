import type { UseQueryResult } from '@tanstack/react-query';
import { Suspense, useMemo, useRef, useState } from 'react';
import type { History, Range } from '@/market/protocol/history.ts';
import { ChartBoundary } from './ChartBoundary.tsx';
import { ChartCard, ChartMessage, ChartPlaceholder } from './ChartStates.tsx';
import { currentChart, renewChart } from './chart/lazyChart.ts';
import { summarize } from './summary.ts';

/** Text alternative: built from the loaded points, so it follows the range and never a tick. */
function Caption({ name, history }: { name: string; history: History }) {
  const text = useMemo(
    () => summarize(name, history.range, history.points),
    [name, history.range, history.points],
  );
  return <figcaption className="sr-only">{text}</figcaption>;
}

function Chart({ symbol, name, history }: { symbol: string; name: string; history: History }) {
  const [Component, setComponent] = useState(currentChart);
  const retries = useRef(0);
  const retry = () => {
    // Some browsers keep a failed import for good: after one new attempt, load the page again.
    if (retries.current >= 1) {
      window.location.reload();
      return;
    }
    retries.current += 1;
    setComponent(() => renewChart());
  };
  return (
    <ChartBoundary onRetry={retry}>
      <figure className="m-0">
        <Caption name={name} history={history} />
        <ChartCard>
          <Suspense fallback={<ChartPlaceholder />}>
            <Component symbol={symbol} history={history} />
          </Suspense>
        </ChartCard>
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
  return (
    <div data-range={range}>
      {content}
      <p className="mt-2 text-right text-xs leading-4 text-muted-foreground">
        <a
          href="https://www.tradingview.com/"
          target="_blank"
          rel="noreferrer noopener"
          className="underline-offset-2 hover:underline"
        >
          Chart by TradingView
        </a>
      </p>
    </div>
  );
}
