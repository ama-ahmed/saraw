import { useRef } from 'react';
import { formatPrice, MISSING } from '@/lib/format.ts';
import { ChangeValue } from '@/list/cells.tsx';
import { usePriceFlash } from '@/list/flash.ts';
import { useQuote } from '@/market/market.tsx';

const PRICE =
  '-mx-2 inline-block rounded-md px-2 text-[40px] leading-[44px] font-bold tabular-nums';

/** The price block with no stock to follow (yet): em dashes, no subscription. */
export function PriceBlockEmpty() {
  return (
    <PriceBlockFrame>
      <span className={PRICE}>{MISSING}</span>
      <Change>
        <span className="font-semibold text-muted-foreground tabular-nums">{MISSING}</span>
        <span className="font-semibold text-muted-foreground tabular-nums">{MISSING}</span>
      </Change>
    </PriceBlockFrame>
  );
}

function PriceBlockFrame({ children }: { children: React.ReactNode }) {
  return <div className="mt-6">{children}</div>;
}

function Change({ children }: { children: React.ReactNode }) {
  return (
    <div className="mt-1 flex flex-wrap items-center gap-x-3 text-[15px] leading-5">
      {children}
      <span className="text-muted-foreground max-sm:basis-full">since previous close</span>
    </div>
  );
}

/**
 * The live price of one stock. It holds the page's subscription to the symbol and is the one
 * component that renders on a tick; the page and the chart do not.
 */
export function LivePrice({ symbol }: { symbol: string }) {
  const quote = useQuote(symbol);
  const ref = useRef<HTMLSpanElement>(null);
  usePriceFlash(ref, quote?.price);
  return (
    <PriceBlockFrame>
      <span ref={ref} className={PRICE} data-testid="live-price">
        {formatPrice(quote?.price)}
      </span>
      <Change>
        <ChangeValue symbol={symbol} kind="change" />
        <ChangeValue symbol={symbol} kind="percent" />
      </Change>
    </PriceBlockFrame>
  );
}
