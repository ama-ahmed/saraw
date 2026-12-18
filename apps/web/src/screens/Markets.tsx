import {
  useCallback,
  useDeferredValue,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useLocation, useSearch } from 'wouter';
import { formatCount } from '@/lib/format.ts';
import { ListBoundary } from '@/list/ListBoundary.tsx';
import { EmptyWatchlist, ListSkeleton, LoadError, NoMatch, NoStocks } from '@/list/ListStates.tsx';
import {
  buildIndex,
  DEFAULT_SORT,
  firstDirection,
  isRankKey,
  normalizeQuery,
  rankedOrder,
  type Sort,
  type SortKey,
  type StockIndex,
  selectInOrder,
  staticOrder,
} from '@/list/order.ts';
import { StockList } from '@/list/StockList.tsx';
import { useIsDesktop } from '@/list/useIsDesktop.ts';
import { useMarket, useRank } from '@/market/market.tsx';
import {
  getCurrentKey,
  savedEntry,
  setScrollProvider,
  setViewProvider,
} from '@/routing/entries.ts';
import { pageTitle } from '@/routing/titles.ts';
import { DEFAULT_STOCK_COUNT, readStocks, type StockCount } from '@/stocks/stockCount.ts';
import { useStocks } from '@/stocks/useStocks.ts';
import { StorageNote } from '@/watchlist/StorageNote.tsx';
import { RemovalRequestContext, useWatchlistSymbols } from '@/watchlist/watchlist.tsx';
import { ConnectionBanner } from './ConnectionBanner.tsx';
import { FilterBar } from './FilterBar.tsx';
import { MarketsHeader } from './MarketsHeader.tsx';
import { SectorTiles } from './SectorTiles.tsx';
import { SummaryStrip } from './SummaryStrip.tsx';
import { type MarketsViewName, readView } from './ViewSwitch.tsx';

const NO_ROWS: never[] = [];
const NO_SECTORS: readonly string[] = [];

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
  sector: string | null;
  summaryHidden: boolean;
}

const SORT_KEYS: readonly unknown[] = [
  'symbol',
  'sector',
  'price',
  'change',
  'changePercent',
  'volume',
  'marketCap',
];

const SUMMARY_HIDDEN_KEY = 'markets.summaryHidden';

function readSummaryHidden(): boolean {
  try {
    return window.localStorage.getItem(SUMMARY_HIDDEN_KEY) === '1';
  } catch {
    return false; // storage blocked: the choice lasts for this visit only
  }
}

function writeSummaryHidden(hidden: boolean): void {
  try {
    window.localStorage.setItem(SUMMARY_HIDDEN_KEY, hidden ? '1' : '0');
  } catch {
    // not kept
  }
}

function isSort(value: unknown): value is Sort {
  if (!value || typeof value !== 'object') return false;
  const { key, direction } = value as Partial<Sort>;
  return SORT_KEYS.includes(key) && (direction === 'asc' || direction === 'desc');
}

/** The order the rows were last built in, for the list it belongs to. */
interface HeldOrder {
  index: StockIndex;
  order: readonly number[];
}

/** What this entry had when the user left it (Back and Forward), or nothing for a new visit. */
function readSavedView(): { view: Partial<MarketsView>; scrollY: number } {
  const entry = savedEntry(getCurrentKey());
  const view = (entry?.view ?? {}) as Partial<MarketsView>;
  return {
    view: {
      search: typeof view.search === 'string' ? view.search : undefined,
      sort: isSort(view.sort) ? view.sort : undefined,
      sector: typeof view.sector === 'string' ? view.sector : undefined,
      summaryHidden: typeof view.summaryHidden === 'boolean' ? view.summaryHidden : undefined,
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
  const [sector, setSector] = useState<string | null>(restored.view.sector ?? null);
  const [summaryHidden, setSummaryHidden] = useState(
    () => restored.view.summaryHidden ?? readSummaryHidden(),
  );
  const summaryId = useId();
  const desktop = useIsDesktop();
  const scrollerRef = useRef<HTMLElement>(null);
  const viewRef = useRef<MarketsView>({ search, sort, sector, summaryHidden });
  viewRef.current = { search, sort, sector, summaryHidden };
  const scrollToRestore = useRef(restored.scrollY);
  useEffect(() => {
    setViewProvider(() => viewRef.current);
    return () => setViewProvider(null);
  }, []);
  // On desktop the table box scrolls, not the page.
  useEffect(() => {
    setScrollProvider(desktop ? () => scrollerRef.current?.scrollTop ?? 0 : null);
    return () => setScrollProvider(null);
  }, [desktop]);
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
  // A sort by a live value follows the server's `rank` (an order of symbols, about once a
  // second, never a price). Until one for this key and list size arrives (and while paused or
  // offline, when none comes) the rows keep the order they had.
  const rank = useRank();
  const rankKey = isRankKey(sort.key) ? sort.key : null;
  const ranked = useMemo(() => {
    if (!index || rankKey === null || rank?.by !== rankKey || rank.count !== stockCount) {
      return null;
    }
    return rankedOrder(index, rank.symbols, sort.direction);
  }, [index, rank, rankKey, stockCount, sort.direction]);
  const wanted = index ? (staticOrder(index, sort) ?? ranked) : null;
  const [lastOrder, setLastOrder] = useState<HeldOrder | null>(null);
  if (index && wanted && (lastOrder?.order !== wanted || lastOrder.index !== index)) {
    setLastOrder({ index, order: wanted }); // remembered for the next sort that has no order yet
  }
  const order = index
    ? (wanted ?? (lastOrder?.index === index ? lastOrder.order : index.orders.symbolAsc))
    : null;
  // A sector the loaded list does not have (a restored filter, another list size) is not applied.
  const activeSector = index && sector !== null && index.sectors.includes(sector) ? sector : null;
  const rows = useMemo(() => {
    if (!index || !order) return NO_ROWS;
    const found = selectInOrder(index, order, deferredSearch, activeSector);
    return inWatchlist ? found.filter((s) => savedSet.has(s.symbol)) : found;
  }, [index, order, deferredSearch, activeSector, inWatchlist, savedSet]);
  const symbols = useMemo(() => rows.map((stock) => stock.symbol), [rows]);

  // Back and Forward: scroll to where the list was left, once its rows exist.
  const hasRows = rows.length > 0;
  useLayoutEffect(() => {
    const target = scrollToRestore.current;
    if (!hasRows || target <= 0) return;
    const getTop = () => (desktop ? (scrollerRef.current?.scrollTop ?? 0) : window.scrollY);
    const setTop = (top: number) => {
      const box = scrollerRef.current;
      if (desktop && box) box.scrollTop = top;
      else if (!desktop) window.scrollTo(0, top);
    };
    setTop(target);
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
      if (Math.abs(getTop() - target) > 2) setTop(target);
      frames += 1;
      if (frames < 30) frame = requestAnimationFrame(hold);
      else stop();
    };
    for (const type of ['wheel', 'touchstart', 'keydown', 'pointerdown'] as const) {
      window.addEventListener(type, onInput, { passive: true, once: true });
    }
    frame = requestAnimationFrame(hold);
    return stop;
  }, [hasRows, desktop]);

  // The list is as long as the stock count says; the server counts breadth over the same stocks.
  // A stock's page needs no breadth and must never be frozen, so leaving Markets turns it off
  // and resumes.
  const { setBreadth, setPaused, setRankBy, setRankCount, setSummary } = useMarket();
  useEffect(() => {
    setBreadth(stockCount);
    setSummary(stockCount);
  }, [stockCount, setBreadth, setSummary]);
  // The server ranks the same stocks while a live-value sort is on, and nothing otherwise.
  useEffect(() => {
    if (rankKey === null) {
      setRankCount(0);
      return;
    }
    setRankBy(rankKey);
    setRankCount(stockCount);
  }, [rankKey, stockCount, setRankBy, setRankCount]);
  useEffect(
    () => () => {
      setBreadth(0);
      setSummary(0);
      setRankCount(0);
      setPaused(false);
    },
    [setBreadth, setSummary, setRankCount, setPaused],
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
  const searching = normalizeQuery(deferredSearch) !== '' || activeSector !== null;
  const loading = !stocks.data && !stocks.isError;
  const failed = !stocks.data && stocks.isError;

  const onSort = (key: SortKey) =>
    setSort((current) =>
      current.key === key
        ? { key, direction: current.direction === 'asc' ? 'desc' : 'asc' }
        : { key, direction: firstDirection(key) },
    );

  const clearSearch = () => {
    setSearch('');
    setSector(null);
    searchRef.current?.focus();
  };
  const toggleSummary = () =>
    setSummaryHidden((hidden) => {
      writeSummaryHidden(!hidden);
      return !hidden;
    });
  const nameOf = useCallback(
    (symbol: string) => {
      const at = index?.positionOf.get(symbol);
      return at === undefined ? undefined : index?.stocks[at]?.name;
    },
    [index],
  );
  const sectors = index?.sectors ?? NO_SECTORS;

  let content: React.ReactNode;
  if (loading) content = <ListSkeleton />;
  else if (failed) {
    content = <LoadError onRetry={() => void stocks.refetch()} retrying={stocks.isFetching} />;
  } else if (inWatchlist && held === 0) {
    content = <EmptyWatchlist onShowAll={() => setView('all')} buttonRef={showAllRef} />;
  } else if (rows.length === 0) {
    content = searching ? (
      <NoMatch
        query={deferredSearch}
        sector={activeSector}
        onClear={clearSearch}
        buttonRef={clearRef}
      />
    ) : (
      <NoStocks />
    );
  } else {
    content = (
      <StockList
        rows={rows}
        symbols={symbols}
        sort={sort}
        onSort={onSort}
        onSector={setSector}
        scrollerRef={scrollerRef}
      />
    );
  }

  return (
    <>
      <title>{pageTitle('Markets')}</title>
      <main className="mx-auto flex w-full max-w-[1360px] flex-col gap-4 px-4 py-6 sm:h-dvh sm:px-6">
        <MarketsHeader
          subtitle={subtitleFor(loading, failed, rows.length, total, searching, inWatchlist)}
          stockCount={stockCount}
          onStockCountChange={setStockCount}
          summaryHidden={summaryHidden}
          onToggleSummary={toggleSummary}
          summaryId={summaryId}
        />
        <ConnectionBanner />
        <div id={summaryId} hidden={summaryHidden} className="flex flex-none flex-col gap-4">
          {summaryHidden ? null : (
            <>
              <SummaryStrip stockCount={stockCount} nameOf={nameOf} />
              <SectorTiles
                stockCount={stockCount}
                sectors={sectors}
                selected={activeSector}
                onSelect={setSector}
              />
            </>
          )}
        </div>
        <FilterBar
          view={view}
          onViewChange={setView}
          search={search}
          onSearch={setSearch}
          searchRef={searchRef}
          sort={sort}
          onSortChange={setSort}
          sectors={sectors}
          sector={activeSector}
          onSectorChange={setSector}
        />
        {inWatchlist ? <StorageNote /> : null}
        <div
          aria-busy={loading}
          className="sm:flex sm:min-h-[220px] sm:flex-1 sm:flex-col sm:overflow-y-auto"
        >
          <RemovalRequestContext.Provider value={inWatchlist ? removal : null}>
            <ListBoundary onReset={() => void stocks.refetch()}>{content}</ListBoundary>
          </RemovalRequestContext.Provider>
        </div>
      </main>
    </>
  );
}
