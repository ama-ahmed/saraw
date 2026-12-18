import { ChevronDownIcon, ChevronUpIcon, PauseIcon, PlayIcon } from 'lucide-react';
import { Button } from '@/components/ui/button.tsx';
import { cn } from '@/lib/utils.ts';
import { useMarket, usePaused } from '@/market/market.tsx';
import { ScreenHeading } from '@/routing/screen.tsx';
import type { StockCount } from '@/stocks/stockCount.ts';
import { ConnectionChip } from './Header.tsx';
import { StatsReadout } from './StatsReadout.tsx';
import { StreamSettings } from './StreamSettings.tsx';

/** Stops the price updates of the connection, or starts them again. */
export function PauseButton() {
  const paused = usePaused();
  const { setPaused } = useMarket();
  return (
    <Button
      type="button"
      variant={paused ? 'default' : 'outline'}
      onClick={() => setPaused(!paused)}
      className={cn(
        'h-10 flex-1 gap-1.5 px-2.5 text-[15px] font-semibold sm:h-8 sm:w-28 sm:flex-none sm:gap-2 sm:px-3 sm:text-sm',
        paused && 'bg-primary text-primary-foreground hover:bg-primary disabled:opacity-100',
      )}
    >
      {paused ? <PlayIcon aria-hidden="true" /> : <PauseIcon aria-hidden="true" />}
      {paused ? 'Resume' : 'Pause'}
    </Button>
  );
}

export interface MarketsHeaderProps {
  subtitle: string;
  stockCount: StockCount;
  onStockCountChange: (count: StockCount) => void;
  summaryHidden: boolean;
  onToggleSummary: () => void;
  /** The id of the folded region, for `aria-controls`. */
  summaryId: string;
}

/**
 * Title and count on the left; the readout, the connection, Stream settings, Pause and
 * Hide summary on the right (wrapping under the title on a narrow window).
 */
export function MarketsHeader({
  subtitle,
  stockCount,
  onStockCountChange,
  summaryHidden,
  onToggleSummary,
  summaryId,
}: MarketsHeaderProps) {
  return (
    <header className="flex flex-none flex-wrap items-end justify-between gap-x-6 gap-y-3">
      <div>
        <ScreenHeading className="text-[26px] leading-8 font-bold tracking-[-0.02em] outline-none sm:text-[32px] sm:leading-[38px]">
          Markets
        </ScreenHeading>
        <p className="text-[15px] leading-[22px] text-muted-foreground tabular-nums">{subtitle}</p>
      </div>
      <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto sm:justify-end">
        <div className="order-last w-full sm:order-none sm:w-auto sm:pr-2">
          <StatsReadout />
        </div>
        <div className="order-first ml-auto sm:order-none sm:ml-0">
          <ConnectionChip />
        </div>
        <div className="order-1 w-full sm:order-none sm:w-auto">
          <StreamSettings stockCount={stockCount} onStockCountChange={onStockCountChange} />
        </div>
        <div className="order-2 flex w-full gap-2 sm:order-none sm:w-auto">
          <PauseButton />
          <Button
            type="button"
            variant="outline"
            aria-expanded={!summaryHidden}
            aria-controls={summaryId}
            onClick={onToggleSummary}
            className="h-10 flex-1 gap-1.5 px-2.5 text-[15px] font-semibold sm:h-8 sm:flex-none sm:px-3 sm:text-sm"
          >
            {summaryHidden ? (
              <ChevronDownIcon aria-hidden="true" />
            ) : (
              <ChevronUpIcon aria-hidden="true" />
            )}
            {summaryHidden ? 'Show summary' : 'Hide summary'}
          </Button>
        </div>
      </div>
    </header>
  );
}
