import { useMemo } from 'react';
import { probeRender } from '@/lib/renderProbe.ts';
import { useStocks } from '@/stocks/useStocks.ts';
import { useWatchlistSymbols } from './watchlist.tsx';

/** How many saved symbols the current stock list holds, or null while no list is known. */
export function useHeldSymbols(): readonly string[] | null {
  const stocks = useStocks().data;
  const saved = useWatchlistSymbols(true);
  const listed = useMemo(() => (stocks ? new Set(stocks.map((s) => s.symbol)) : null), [stocks]);
  return useMemo(() => (listed ? saved.filter((s) => listed.has(s)) : null), [listed, saved]);
}

/**
 * The label of the "Watchlist" option: the word and its count in one inline run, joined by a
 * real space so the accessible name reads "Watchlist 3". Renders for a toggle; nothing around
 * it does.
 */
export function WatchlistCount() {
  probeRender('WatchlistCount');
  const held = useHeldSymbols();
  if (!held) return <span>Watchlist</span>;
  return (
    <span>
      Watchlist{' '}
      <span className="ml-0.5 text-[13px] leading-5 font-semibold text-muted-foreground tabular-nums in-data-active:text-foreground">
        {held.length}
      </span>
    </span>
  );
}
