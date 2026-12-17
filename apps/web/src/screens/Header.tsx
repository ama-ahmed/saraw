import { InfoIcon } from 'lucide-react';
import { Badge, badgeVariants } from '@/components/ui/badge.tsx';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip.tsx';
import { cn } from '@/lib/utils.ts';
import { useConnectionState } from '@/market/market.tsx';
import type { ConnectionState } from '@/market/marketSocket.ts';
import { ScreenHeading } from '@/routing/screen.tsx';

const WORDS: Record<ConnectionState, string> = {
  connecting: 'Connecting',
  live: 'Live',
  reconnecting: 'Reconnecting',
  offline: 'Offline',
};

const DOTS: Record<ConnectionState, string> = {
  connecting: 'border-2 border-muted-foreground bg-transparent',
  live: 'bg-gain',
  reconnecting: 'bg-(--warn-dot)',
  offline: 'bg-muted-foreground',
};

/** The connection state as a dot and a word. The only live region on the screen. */
export function ConnectionChip() {
  const state = useConnectionState();
  return (
    <Badge
      variant="outline"
      role="status"
      className="h-7 gap-2 bg-card px-3 text-[13px] font-semibold"
    >
      <span aria-hidden="true" className={cn('size-2 shrink-0 rounded-full', DOTS[state])} />
      {WORDS[state]}
    </Badge>
  );
}

const DESCRIPTION = 'Prices come from a simulator, not a real market feed.';

export function SimulatedPricesBadge() {
  return (
    <>
      <Tooltip>
        <TooltipTrigger
          aria-describedby="simulated-prices-description"
          className={cn(
            badgeVariants({ variant: 'outline' }),
            'relative h-7 gap-1.5 overflow-visible bg-card px-3 text-[13px] font-semibold',
            // 40 px tap area on a phone; the visible chip stays 28 px
            'after:absolute after:inset-x-0 after:-inset-y-[7px] after:content-[""] sm:after:hidden',
          )}
        >
          <InfoIcon aria-hidden="true" />
          Simulated prices
        </TooltipTrigger>
        <TooltipContent>{DESCRIPTION}</TooltipContent>
      </Tooltip>
      <span id="simulated-prices-description" className="sr-only">
        {DESCRIPTION}
      </span>
    </>
  );
}

export function Header({ subtitle }: { subtitle: string }) {
  return (
    <header className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
      <div>
        <ScreenHeading className="text-[26px] leading-8 font-bold tracking-[-0.02em] outline-none sm:text-[32px] sm:leading-[38px]">
          Markets
        </ScreenHeading>
        <p className="text-[15px] leading-[22px] text-muted-foreground tabular-nums">{subtitle}</p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <SimulatedPricesBadge />
        <ConnectionChip />
      </div>
    </header>
  );
}
