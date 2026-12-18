import { useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useSearch } from 'wouter';
import { formatCount } from '@/lib/format.ts';
import { ListBoundary } from '@/list/ListBoundary.tsx';
import { EmptyWatchlist, ListSkeleton, LoadError, NoMatch, NoStocks } from '@/list/ListStates.tsx';
import {
  buildIndex,
  DEFAULT_SORT,
  normalizeQuery,
  type Sort,
  type SortKey,
  selectStocks,
} from '@/list/order.ts';
import { StockList } from '@/list/StockList.tsx';
import { useMarket } from '@/market/market.tsx';
import { getCurrentKey, savedEntry, setViewProvider } from '@/routing/entries.ts';
import { pageTitle } from '@/routing/titles.ts';
import { DEFAULT_STOCK_COUNT, readStocks, type StockCount } from '@/stocks/stockCount.ts';
import { useStocks } from '@/stocks/useStocks.ts';
import { StorageNote } from '@/watchlist/StorageNote.tsx';
import { RemovalRequestContext, useWatchlistSymbols } from '@/watchlist/watchlist.tsx';
import { ConnectionBanner } from './ConnectionBanner.tsx';
import { Header } from './Header.tsx';
import { Toolbar } from './Toolbar.tsx';
import { type MarketsViewName, readView, ViewSwitch } from './ViewSwitch.tsx';

const NO_ROWS: never[] = [];

function subtitleFor(
  loading: boolean,
  failed: boolean,
  shown: number,
  total: number,
  searching: boolean,
  watchlist: boolean,
) {
  if (loading) return 'Loading stocks';
  if (failed) return 'Stock list unavailable';
  if (watchlist) {
    if (total === 0) return '0 stocks in your watchlist';
    if (searching) return `${formatCount(shown)} of ${formatCount(total)} stocks in your watchlist`;
    return `${formatCount(total)} ${total === 1 ? 'stock' : 'stocks'} in your watchlist`;
  }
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
  const addressSearch = useSearch();
  const [, navigate] = useLocation();
  const { view, dirty: viewDirty } = readView(addressSearch);
  const { count: stockCount, dirty: countDirty } = readStocks(addressSearch);
  const dirty = viewDirty || countDirty;
  const inWatchlist = view === 'watchlist';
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
  const searchRef = useRef<HTMLInputElement>(null);

  const index = useMemo(() => (stocks.data ? buildIndex(stocks.data) : null), [stocks.data]);
  // Disabled in the All view: a toggle there never renders Markets.
  const saved = useWatchlistSymbols(inWatchlist);
  const savedSet = useMemo(() => new Set(saved), [saved]);
  const held = useMemo(
    () =>
      inWatchlist && stocks.data ? stocks.data.filter((s) => savedSet.has(s.symbol)).length : 0,
    [inWatchlist, stocks.data, savedSet],
  );
  const rows = useMemo(() => {
    if (!index) return NO_ROWS;
    const found = selectStocks(index, sort, deferredSearch);
    return inWatchlist ? found.filter((s) => savedSet.has(s.symbol)) : found;
  }, [index, sort, deferredSearch, inWatchlist, savedSet]);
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

  // The list is as long as the stock count says; the server counts breadth over the same stocks.
  // A stock's page needs no breadth and must never be frozen, so leaving Markets turns it off
  // and resumes.
  const { setBreadth, setPaused } = useMarket();
  useEffect(() => {
    setBreadth(stockCount);
  }, [stockCount, setBreadth]);
  useEffect(
    () => () => {
      setBreadth(0);
      setPaused(false);
    },
    [setBreadth, setPaused],
  );

  // An unusable `view` or `stocks` is removed from the address (replacing the entry).
  useEffect(() => {
    if (!dirty) return;
    const params = new URLSearchParams(addressSearch);
    if (viewDirty) params.delete('view');
    if (countDirty) params.delete('stocks');
    const rest = params.toString();
    navigate(rest ? `/?${rest}` : '/', { replace: true });
  }, [dirty, viewDirty, countDirty, addressSearch, navigate]);

  const setView = (next: MarketsViewName) => {
    const params = new URLSearchParams(addressSearch);
    if (next === 'watchlist') params.set('view', 'watchlist');
    else params.delete('view');
    const rest = params.toString();
    navigate(rest ? `/?${rest}` : '/', { replace: true });
  };

  const setStockCount = (next: StockCount) => {
    const params = new URLSearchParams(addressSearch);
    if (next === DEFAULT_STOCK_COUNT) params.delete('stocks');
    else params.set('stocks', String(next));
    const rest = params.toString();
    navigate(rest ? `/?${rest}` : '/', { replace: true });
  };

  // After a removal in the Watchlist view, focus goes to the row now in its place.
  const removal = useRef<string | null>(null);
  const showAllRef = useRef<HTMLButtonElement>(null);
  const clearRef = useRef<HTMLButtonElement>(null);
  const previousSymbols = useRef<readonly string[]>(symbols);
  useLayoutEffect(() => {
    const removed = removal.current;
    const before = previousSymbols.current;
    previousSymbols.current = symbols;
    if (removed === null) return;
    removal.current = null;
    if (!inWatchlist) return;
    const at = before.indexOf(removed);
    if (at < 0) return;
    const target = symbols[Math.min(at, symbols.length - 1)];
    if (target === undefined) {
      (showAllRef.current ?? clearRef.current)?.focus();
      return;
    }
    document.querySelector<HTMLElement>(`[data-watch-star="${CSS.escape(target)}"]`)?.focus();
  }, [symbols, inWatchlist]);

  const total = inWatchlist ? held : (stocks.data?.length ?? 0);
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
  } else if (inWatchlist && held === 0) {
    content = <EmptyWatchlist onShowAll={() => setView('all')} buttonRef={showAllRef} />;
  } else if (rows.length === 0) {
    content = searching ? (
      <NoMatch query={deferredSearch} onClear={clearSearch} buttonRef={clearRef} />
    ) : (
      <NoStocks />
    );
  } else {
    content = <StockList rows={rows} symbols={symbols} sort={sort} onSort={onSort} />;
  }

  return (
    <>
      <title>{pageTitle('Markets')}</title>
      <main className="mx-auto min-h-screen w-full max-w-[1120px] px-4 py-6 sm:px-8 sm:py-8">
        <Header
          subtitle={subtitleFor(loading, failed, rows.length, total, searching, inWatchlist)}
        />
        <ConnectionBanner />
        <ViewSwitch view={view} onChange={setView} />
        {inWatchlist ? <StorageNote /> : null}
        <Toolbar
          search={search}
          onSearch={setSearch}
          searchRef={searchRef}
          sort={sort}
          onSortChange={setSort}
          stockCount={stockCount}
          onStockCountChange={setStockCount}
        />
        <div aria-busy={loading}>
          <RemovalRequestContext.Provider value={inWatchlist ? removal : null}>
            <ListBoundary onReset={() => void stocks.refetch()}>{content}</ListBoundary>
          </RemovalRequestContext.Provider>
        </div>
      </main>
    </>
  );
}
