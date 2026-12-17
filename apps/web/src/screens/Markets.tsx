import { useDeferredValue, useMemo, useRef, useState } from 'react';
import { TooltipProvider } from '@/components/ui/tooltip.tsx';
import { formatCount } from '@/lib/format.ts';
import { ListBoundary } from '@/list/ListBoundary.tsx';
import { ListSkeleton, LoadError, NoMatch, NoStocks } from '@/list/ListStates.tsx';
import {
  buildIndex,
  DEFAULT_SORT,
  normalizeQuery,
  type Sort,
  type SortKey,
  selectStocks,
} from '@/list/order.ts';
import { StockList } from '@/list/StockList.tsx';
import { useStocks } from '@/stocks/useStocks.ts';
import { ConnectionBanner } from './ConnectionBanner.tsx';
import { Header } from './Header.tsx';
import { StatsPanel } from './StatsPanel.tsx';
import { readStatsOn, writeStatsOn } from './statsStorage.ts';
import { Toolbar } from './Toolbar.tsx';

const NO_ROWS: never[] = [];

function subtitleFor(
  loading: boolean,
  failed: boolean,
  shown: number,
  total: number,
  searching: boolean,
) {
  if (loading) return 'Loading stocks';
  if (failed) return 'Stock list unavailable';
  if (searching) return `${formatCount(shown)} of ${formatCount(total)} stocks`;
  return `${formatCount(total)} ${total === 1 ? 'stock' : 'stocks'}`;
}

/**
 * The Markets screen. It holds the list, the search and the sort, and never a price: prices
 * are read by the cells, one symbol each.
 */
export function Markets() {
  const stocks = useStocks();
  const [search, setSearch] = useState('');
  const deferredSearch = useDeferredValue(search);
  const [sort, setSort] = useState<Sort>(DEFAULT_SORT);
  const [statsOn, setStatsOn] = useState(readStatsOn);
  const searchRef = useRef<HTMLInputElement>(null);

  const index = useMemo(() => (stocks.data ? buildIndex(stocks.data) : null), [stocks.data]);
  const rows = useMemo(
    () => (index ? selectStocks(index, sort, deferredSearch) : NO_ROWS),
    [index, sort, deferredSearch],
  );
  const symbols = useMemo(() => rows.map((stock) => stock.symbol), [rows]);

  const total = stocks.data?.length ?? 0;
  const searching = normalizeQuery(deferredSearch) !== '';
  const loading = !stocks.data && !stocks.isError;
  const failed = !stocks.data && stocks.isError;

  const onSort = (key: SortKey) =>
    setSort((current) =>
      current.key === key
        ? { key, direction: current.direction === 'asc' ? 'desc' : 'asc' }
        : { key, direction: 'asc' },
    );

  const clearSearch = () => {
    setSearch('');
    searchRef.current?.focus();
  };

  let content: React.ReactNode;
  if (loading) content = <ListSkeleton />;
  else if (failed) {
    content = <LoadError onRetry={() => void stocks.refetch()} retrying={stocks.isFetching} />;
  } else if (rows.length === 0) {
    content = searching ? <NoMatch query={deferredSearch} onClear={clearSearch} /> : <NoStocks />;
  } else {
    content = <StockList rows={rows} symbols={symbols} sort={sort} onSort={onSort} />;
  }

  return (
    <TooltipProvider>
      <main className="mx-auto min-h-screen w-full max-w-[1120px] px-4 py-6 sm:px-8 sm:py-8">
        <Header subtitle={subtitleFor(loading, failed, rows.length, total, searching)} />
        <ConnectionBanner />
        <Toolbar
          search={search}
          onSearch={setSearch}
          searchRef={searchRef}
          sort={sort}
          onSortChange={setSort}
          statsOn={statsOn}
          onStatsChange={(on) => {
            setStatsOn(on);
            writeStatsOn(on);
          }}
        />
        <div aria-busy={loading}>
          <ListBoundary onReset={() => void stocks.refetch()}>{content}</ListBoundary>
        </div>
      </main>
      {statsOn ? <StatsPanel /> : null}
    </TooltipProvider>
  );
}
