import { memo, useMemo, useRef } from 'react';
import { TableCell } from '@/components/ui/table.tsx';
import {
  direction,
  formatChange,
  formatChangePercent,
  formatPrice,
  formatRangePrice,
  formatVolume,
  MISSING,
} from '@/lib/format.ts';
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
  pill = false,
}: {
  symbol: string;
  kind: 'change' | 'percent';
  /** Desktop's Change % column: the value on a tinted, fully round background. */
  pill?: boolean;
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
        pill &&
          'min-w-[72px] justify-center rounded-full px-2.5 py-0.5 text-[13px] leading-5 font-bold',
        dir === 'up' && 'text-gain',
        dir === 'down' && 'text-loss',
        dir === 'flat' && 'text-muted-foreground',
        pill && dir === 'up' && 'bg-gain-tint',
        pill && dir === 'down' && 'bg-loss-tint',
        pill && dir === 'flat' && 'bg-muted',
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

const SPARK_WIDTH = 84;
const SPARK_HEIGHT = 28;

/** The path of the day's prices, the last point at the live price, scaled to its own range. */
export function sparkPath(spark: readonly number[], price: number): string {
  const values = spark.slice(0, -1);
  values.push(price);
  let low = Number.POSITIVE_INFINITY;
  let high = Number.NEGATIVE_INFINITY;
  for (const value of values) {
    if (value < low) low = value;
    if (value > high) high = value;
  }
  const span = high - low || 1;
  const step = SPARK_WIDTH / (values.length - 1);
  let path = '';
  for (let i = 0; i < values.length; i++) {
    const x = (i * step).toFixed(1);
    const y = (2 + (SPARK_HEIGHT - 4) * (1 - ((values[i] as number) - low) / span)).toFixed(1);
    path += `${i === 0 ? 'M' : 'L'}${x} ${y}`;
  }
  return path;
}

/** Where `value` sits between `low` and `high`, in percent, kept inside the bar. */
export function rangePosition(value: number, low: number, high: number): number {
  if (!(high > low)) return 50;
  return Math.min(100, Math.max(0, ((value - low) / (high - low)) * 100));
}

function DayRange({
  low,
  high,
  price,
  previousClose,
}: {
  low: number | undefined;
  high: number | undefined;
  price: number | undefined;
  previousClose: number | undefined;
}) {
  if (low === undefined || high === undefined || price === undefined) return <>{MISSING}</>;
  return (
    <span className="flex items-center gap-2 text-xs leading-4 text-muted-foreground tabular-nums">
      <span className="sr-only">
        Day range {formatRangePrice(low)} to {formatRangePrice(high)}
      </span>
      <span aria-hidden="true">{formatRangePrice(low)}</span>
      <span aria-hidden="true" className="relative h-1 min-w-8 flex-1 rounded-full bg-border">
        {previousClose !== undefined ? (
          <span
            className="absolute top-1/2 h-2.5 w-0.5 -translate-x-1/2 -translate-y-1/2 bg-line-outline"
            style={{ left: `${rangePosition(previousClose, low, high)}%` }}
          />
        ) : null}
        <span
          data-slot="range-marker"
          className="absolute top-1/2 h-3 w-1 -translate-x-1/2 -translate-y-1/2 rounded-[2px] bg-foreground"
          style={{ left: `${rangePosition(price, low, high)}%` }}
        />
      </span>
      <span aria-hidden="true">{formatRangePrice(high)}</span>
    </span>
  );
}

function Spark({
  spark,
  price,
  dir,
}: {
  spark: readonly number[] | undefined;
  price: number | undefined;
  dir: 'up' | 'down' | 'flat';
}) {
  // Rebuilt only when this row's price or spark changes, not for its other fields.
  const path = useMemo(
    () => (spark && price !== undefined ? sparkPath(spark, price) : null),
    [spark, price],
  );
  if (path === null) return <>{MISSING}</>;
  return (
    <svg
      aria-hidden="true"
      focusable="false"
      width={SPARK_WIDTH}
      height={SPARK_HEIGHT}
      viewBox={`0 0 ${SPARK_WIDTH} ${SPARK_HEIGHT}`}
      className={cn(
        dir === 'up' && 'text-gain',
        dir === 'down' && 'text-loss',
        dir === 'flat' && 'text-muted-foreground',
      )}
    >
      <path
        d={path}
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinejoin="round"
        strokeLinecap="round"
      />
    </svg>
  );
}

export const CELL = 'overflow-hidden p-0 px-4 align-middle shadow-[inset_0_-1px_0_var(--border)]';

/**
 * The day range, the 1D line and the volume of one row: three table cells that read the same
 * quote through one subscription.
 */
export const DayCells = memo(function DayCells({ symbol }: { symbol: string }) {
  probeRender('DayCells', symbol);
  const quote = useQuote(symbol, { retain: false });
  const price = quote?.price;
  const previousClose = quote ? Math.round((quote.price - quote.change) * 100) / 100 : undefined;
  return (
    <>
      <TableCell className={cn(CELL)}>
        <DayRange low={quote?.low} high={quote?.high} price={price} previousClose={previousClose} />
      </TableCell>
      <TableCell className={cn(CELL)}>
        <Spark spark={quote?.spark} price={price} dir={direction(quote?.change)} />
      </TableCell>
      <TableCell className={cn(CELL, 'text-right text-sm tabular-nums')}>
        {formatVolume(quote?.volume)}
      </TableCell>
    </>
  );
});
