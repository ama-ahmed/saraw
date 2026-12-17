import { useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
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
import { getCurrentKey, savedEntry, setViewProvider } from '@/routing/entries.ts';
import { pageTitle } from '@/routing/titles.ts';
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

interface MarketsView {
  search: string;
  sort: Sort;
}

function isSort(value: unknown): value is Sort {
  if (!value || typeof value !== 'object') return false;
  const { key, direction } = value as Partial<Sort>;
  return (key === 'symbol' || key === 'sector') && (direction === 'asc' || direction === 'desc');
}

/** What this entry had when the user left it (Back and Forward), or nothing for a new visit. */
function readSavedView(): { view: Partial<MarketsView>; scrollY: number } {
  const entry = savedEntry(getCurrentKey());
  const view = (entry?.view ?? {}) as Partial<MarketsView>;
  return {
    view: {
      search: typeof view.search === 'string' ? view.search : undefined,
      sort: isSort(view.sort) ? view.sort : undefined,
    },
    scrollY: entry?.scrollY ?? 0,
  };
}

/**
 * The Markets screen. It holds the list, the search and the sort, and never a price: prices
 * are read by the cells, one symbol each.
 */
export function Markets() {
  const stocks = useStocks();
  const [restored] = useState(readSavedView);
  const [search, setSearch] = useState(restored.view.search ?? '');
  const deferredSearch = useDeferredValue(search);
  const [sort, setSort] = useState<Sort>(restored.view.sort ?? DEFAULT_SORT);
  const viewRef = useRef<MarketsView>({ search, sort });
  viewRef.current = { search, sort };
  const scrollToRestore = useRef(restored.scrollY);
  useEffect(() => {
    setViewProvider(() => viewRef.current);
    return () => setViewProvider(null);
  }, []);
  const [statsOn, setStatsOn] = useState(readStatsOn);
  const searchRef = useRef<HTMLInputElement>(null);

  const index = useMemo(() => (stocks.data ? buildIndex(stocks.data) : null), [stocks.data]);
  const rows = useMemo(
    () => (index ? selectStocks(index, sort, deferredSearch) : NO_ROWS),
    [index, sort, deferredSearch],
  );
  const symbols = useMemo(() => rows.map((stock) => stock.symbol), [rows]);

  // Back and Forward: scroll to where the list was left, once its rows exist.
  const hasRows = rows.length > 0;
  useLayoutEffect(() => {
    const target = scrollToRestore.current;
    if (!hasRows || target <= 0) return;
    window.scrollTo(0, target);
    // The virtualizer measures the list after this and may move the page to the top once:
    // hold the position for a few frames, and stop at the first input from the user.
    let frame = 0;
    let frames = 0;
    let userMoved = false;
    const onInput = () => {
      userMoved = true;
      stop();
    };
    const stop = () => {
      cancelAnimationFrame(frame);
      if (frames >= 30 || userMoved) scrollToRestore.current = 0;
      for (const type of ['wheel', 'touchstart', 'keydown', 'pointerdown'] as const) {
        window.removeEventListener(type, onInput);
      }
    };
    const hold = () => {
      if (Math.abs(window.scrollY - target) > 2) window.scrollTo(0, target);
      frames += 1;
      if (frames < 30) frame = requestAnimationFrame(hold);
      else stop();
    };
    for (const type of ['wheel', 'touchstart', 'keydown', 'pointerdown'] as const) {
      window.addEventListener(type, onInput, { passive: true, once: true });
    }
    frame = requestAnimationFrame(hold);
    return stop;
  }, [hasRows]);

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
    <>
      <title>{pageTitle('Markets')}</title>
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
    </>
  );
}
