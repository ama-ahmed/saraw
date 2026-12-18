import { ChevronLeftIcon } from 'lucide-react';
import type { MouseEvent } from 'react';
import { cn } from '@/lib/utils.ts';
import { stocksSuffix, useStockCount } from '@/stocks/stockCount.ts';
import { navigateTo, openedFromMarkets } from './entries.ts';

/**
 * The stock page's "Markets" link. A plain click goes back when the entry before this one is
 * the list it was opened from (so the list returns in place and history does not grow);
 * otherwise it moves to `/`. Other clicks are left to the browser.
 */
export function BackLink({ className }: { className?: string }) {
  const href = `/${stocksSuffix(useStockCount())}`;
  const onClick = (event: MouseEvent<HTMLAnchorElement>) => {
    if (
      event.defaultPrevented ||
      event.button !== 0 ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey
    ) {
      return;
    }
    event.preventDefault();
    if (openedFromMarkets()) history.back();
    else navigateTo(href);
  };
  return (
    <a
      href={href}
      onClick={onClick}
      className={cn(
        '-ml-2 inline-flex h-10 items-center gap-1 rounded-lg px-2 text-[15px] font-semibold text-muted-foreground hover:bg-muted hover:text-foreground sm:h-8',
        className,
      )}
    >
      <ChevronLeftIcon aria-hidden="true" className="size-4" />
      Markets
    </a>
  );
}
