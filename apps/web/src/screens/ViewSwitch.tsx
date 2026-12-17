import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs.tsx';
import { WatchlistCount } from '@/watchlist/WatchlistCount.tsx';

export type MarketsViewName = 'all' | 'watchlist';

/** The view in an address's query, and whether an unusable `view` has to be removed from it. */
export function readView(search: string): { view: MarketsViewName; dirty: boolean } {
  const raw = new URLSearchParams(search).getAll('view');
  if (raw.length === 0) return { view: 'all', dirty: false };
  if (raw.length === 1 && raw[0] === 'watchlist') return { view: 'watchlist', dirty: false };
  return { view: 'all', dirty: true };
}

const TRIGGER =
  'min-w-20 px-4 text-[15px] font-semibold text-muted-foreground data-active:border-input data-active:bg-card data-active:text-foreground';

export function ViewSwitch({
  view,
  onChange,
}: {
  view: MarketsViewName;
  onChange: (view: MarketsViewName) => void;
}) {
  return (
    <Tabs
      value={view}
      onValueChange={(value) => {
        if (value === 'all' || value === 'watchlist') onChange(value);
      }}
      className="mb-3 mt-2"
    >
      <TabsList
        aria-label="Stocks to show"
        activateOnFocus
        className="w-full group-data-horizontal/tabs:h-12 sm:w-fit sm:group-data-horizontal/tabs:h-8"
      >
        <TabsTrigger value="all" className={TRIGGER}>
          All
        </TabsTrigger>
        <TabsTrigger value="watchlist" className={TRIGGER}>
          Watchlist
          <WatchlistCount />
        </TabsTrigger>
      </TabsList>
    </Tabs>
  );
}
