import { SearchXIcon, StarIcon, TriangleAlertIcon } from 'lucide-react';
import type { Ref } from 'react';
import { Button } from '@/components/ui/button.tsx';
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@/components/ui/empty.tsx';
import { Skeleton } from '@/components/ui/skeleton.tsx';
import { CARD_HEIGHT, TABLE_ROW_HEIGHT } from './StockList.tsx';
import { useIsDesktop } from './useIsDesktop.ts';

const SURFACE = 'overflow-clip rounded-2xl border border-border bg-card';
/** The empty states' dashed outline: the `line-outline` colour, dark enough to see (3:1). */
const OUTLINED = 'overflow-clip rounded-2xl border border-line-outline bg-card';
const PLACEHOLDER_ROWS = 8;

/** Placeholder rows in the shape of the list: table rows, or cards on a phone. */
export function ListSkeleton() {
  const desktop = useIsDesktop();
  const height = desktop ? TABLE_ROW_HEIGHT : CARD_HEIGHT;
  return (
    <div className={SURFACE} data-testid="list-skeleton">
      {Array.from({ length: PLACEHOLDER_ROWS }, (_, i) => (
        <div
          // biome-ignore lint/suspicious/noArrayIndexKey: static placeholders
          key={i}
          className="flex items-center gap-3 px-4 shadow-[inset_0_-1px_0_var(--border)]"
          style={{ height }}
        >
          <Skeleton className="size-9 shrink-0 rounded-full bg-skeleton sm:size-9" />
          <div className="flex min-w-0 flex-1 flex-col gap-2">
            <Skeleton className="h-3.5 w-16 bg-skeleton" />
            <Skeleton className="h-3 w-40 max-w-full bg-skeleton" />
          </div>
          <Skeleton className="h-4 w-20 bg-skeleton" />
        </div>
      ))}
    </div>
  );
}

export function LoadError({ onRetry, retrying }: { onRetry: () => void; retrying: boolean }) {
  return (
    <Empty className={`${SURFACE} py-12`}>
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <TriangleAlertIcon aria-hidden="true" />
        </EmptyMedia>
        <EmptyTitle className="text-lg leading-[26px] font-bold">
          Couldn't load the stock list
        </EmptyTitle>
        <EmptyDescription>
          The server didn't answer. Check that it's running, then try again.
        </EmptyDescription>
      </EmptyHeader>
      <EmptyContent>
        <Button
          type="button"
          onClick={onRetry}
          disabled={retrying}
          className="h-10 px-4 text-sm font-semibold"
        >
          Try again
        </Button>
      </EmptyContent>
    </Empty>
  );
}

export function NoMatch({
  query,
  sector = null,
  onClear,
  buttonRef,
}: {
  query: string;
  /** The sector filter, if one is set. */
  sector?: string | null;
  onClear: () => void;
  buttonRef?: Ref<HTMLButtonElement>;
}) {
  return (
    <Empty className={`${OUTLINED} py-12`}>
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <SearchXIcon aria-hidden="true" />
        </EmptyMedia>
        <EmptyTitle className="text-lg leading-[26px] font-bold">
          {query.trim() === ''
            ? `No stocks in ${sector ?? 'this sector'}`
            : `No stocks match “${query.trim()}”${sector ? ` in ${sector}` : ''}`}
        </EmptyTitle>
        <EmptyDescription>
          {query.trim() === ''
            ? 'Pick another sector, or clear the filter.'
            : 'Try a symbol like AAPL or part of a company name.'}
        </EmptyDescription>
      </EmptyHeader>
      <EmptyContent>
        <Button
          ref={buttonRef}
          type="button"
          variant="outline"
          onClick={onClear}
          className="h-10 px-4 text-sm font-semibold"
        >
          {sector ? 'Clear search and filter' : 'Clear search'}
        </Button>
      </EmptyContent>
    </Empty>
  );
}

export function NoStocks() {
  return (
    <Empty className={`${SURFACE} py-12`}>
      <EmptyHeader>
        <EmptyTitle className="text-lg leading-[26px] font-bold">No stocks to show</EmptyTitle>
        <EmptyDescription>The server's list is empty.</EmptyDescription>
      </EmptyHeader>
    </Empty>
  );
}

export function EmptyWatchlist({
  onShowAll,
  buttonRef,
}: {
  onShowAll: () => void;
  buttonRef: Ref<HTMLButtonElement>;
}) {
  return (
    <Empty className={`${OUTLINED} py-12`}>
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <StarIcon aria-hidden="true" />
        </EmptyMedia>
        <EmptyTitle className="text-lg leading-[26px] font-bold">
          Your watchlist is empty
        </EmptyTitle>
        <EmptyDescription>Press the star next to a stock to add it here.</EmptyDescription>
      </EmptyHeader>
      <EmptyContent>
        <Button
          ref={buttonRef}
          type="button"
          variant="outline"
          onClick={onShowAll}
          className="h-10 px-4 text-sm font-semibold"
        >
          Show all stocks
        </Button>
      </EmptyContent>
    </Empty>
  );
}
