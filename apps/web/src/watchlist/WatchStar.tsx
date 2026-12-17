import { StarIcon } from 'lucide-react';
import { memo, useContext } from 'react';
import { probeRender } from '@/lib/renderProbe.ts';
import { cn } from '@/lib/utils.ts';
import { RemovalRequestContext, useIsWatched, useToggleWatch } from './watchlist.tsx';

/** The star: a 40 x 40 px toggle button. Its name never changes; `aria-pressed` is the state. */
export const WatchStar = memo(function WatchStar({ symbol }: { symbol: string }) {
  probeRender('WatchStar', symbol);
  const watched = useIsWatched(symbol);
  const toggle = useToggleWatch();
  const removal = useContext(RemovalRequestContext);
  return (
    <button
      type="button"
      aria-pressed={watched}
      aria-label={`Watch ${symbol}`}
      data-watch-star={symbol}
      onClick={(event) => {
        if (removal && watched && document.activeElement === event.currentTarget) {
          removal.current = symbol;
        }
        toggle(symbol);
      }}
      className="relative z-[1] inline-flex size-10 shrink-0 items-center justify-center rounded-full outline-none hover:bg-muted focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-ring"
    >
      <StarIcon
        aria-hidden="true"
        className={cn(
          'size-5',
          watched ? 'fill-primary stroke-primary' : 'fill-none stroke-muted-foreground',
        )}
      />
    </button>
  );
});
