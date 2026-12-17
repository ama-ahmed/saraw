import { memo, useRef } from 'react';
import { direction, formatChange, formatChangePercent, formatPrice } from '@/lib/format.ts';
import { probeRender } from '@/lib/renderProbe.ts';
import { cn } from '@/lib/utils.ts';
import { useQuote } from '@/market/market.tsx';
import { usePriceFlash } from './flash.ts';
import { sectorStyle } from './sector.ts';

/** Small filled triangle, decorative: the sign carries the meaning for screen readers. */
function TrendIcon({ direction: dir }: { direction: 'up' | 'down' }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 8 8"
      className="size-2 shrink-0"
      fill="currentColor"
      focusable="false"
    >
      {dir === 'up' ? <path d="M4 1 7.5 7h-7z" /> : <path d="M4 7 .5 1h7z" />}
    </svg>
  );
}

/** The price. Reads its own quote; flashes from a ref when the price changes. */
export const PriceValue = memo(function PriceValue({ symbol }: { symbol: string }) {
  probeRender('PriceValue', symbol);
  const quote = useQuote(symbol, { retain: false });
  const ref = useRef<HTMLSpanElement>(null);
  usePriceFlash(ref, quote?.price);
  return (
    <span
      ref={ref}
      className="-mx-1.5 inline-block rounded-md px-1.5 py-0.5 font-[650] tabular-nums"
    >
      {formatPrice(quote?.price)}
    </span>
  );
});

/** Change or change percent, with sign, icon and color. Each takes its direction from its own value as shown. */
export const ChangeValue = memo(function ChangeValue({
  symbol,
  kind,
}: {
  symbol: string;
  kind: 'change' | 'percent';
}) {
  probeRender(kind === 'change' ? 'ChangeValue' : 'PercentValue', symbol);
  const quote = useQuote(symbol, { retain: false });
  const value = kind === 'change' ? quote?.change : quote?.changePercent;
  const dir = direction(value);
  const text = kind === 'change' ? formatChange(value) : formatChangePercent(value);
  return (
    <span
      className={cn(
        'inline-flex items-center justify-end gap-1 font-semibold tabular-nums',
        dir === 'up' && 'text-gain',
        dir === 'down' && 'text-loss',
        dir === 'flat' && 'text-muted-foreground',
      )}
      data-direction={dir}
    >
      {dir !== 'flat' ? <TrendIcon direction={dir} /> : null}
      {text}
    </span>
  );
});

export function Avatar({
  symbol,
  sector,
  className,
}: {
  symbol: string;
  sector: string;
  className?: string;
}) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        'flex size-9 shrink-0 items-center justify-center rounded-full text-[15px] font-bold',
        className,
      )}
      style={sectorStyle(sector)}
    >
      {symbol.charAt(0)}
    </span>
  );
}
