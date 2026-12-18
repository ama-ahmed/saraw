import { memo } from 'react';
import { formatMarketCap, formatPrice, formatVolume } from '@/lib/format.ts';
import { rangePosition } from '@/list/cells.tsx';
import { useQuote } from '@/market/market.tsx';
import type { Stock } from '@/market/protocol/schemas.ts';
import { LivePrice, PriceBlockEmpty } from './LivePrice.tsx';

function Row({ label, value, testId }: { label: string; value: string; testId: string }) {
  return (
    <div className="flex items-baseline justify-between border-t border-border/70 py-2.5 text-[13px] leading-[18px]">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="m-0 font-semibold tabular-nums" data-testid={testId}>
        {value}
      </dd>
    </div>
  );
}

/**
 * Day range, volume and previous close from the quote; average volume and market cap from the
 * stock list. The two volumes are shown side by side, not as a share: the quote's volume counts
 * since the server started, the average is a whole trading day. A leaf that follows the live quote itself.
 */
const DayFigures = memo(function DayFigures({
  symbol,
  stock,
}: {
  symbol: string;
  stock: Stock | undefined;
}) {
  const quote = useQuote(symbol, { retain: false });
  const low = quote?.low;
  const high = quote?.high;
  const price = quote?.price;
  const volume = quote?.volume;
  const average = stock?.averageVolume;
  const hasRange = low !== undefined && high !== undefined && price !== undefined;
  const previousClose = quote ? quote.price - quote.change : undefined;
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-1.5">
        <span className="text-[12.5px] leading-4 text-muted-foreground">Day range</span>
        <div aria-hidden="true" className="relative h-1.5 rounded-full bg-muted">
          {hasRange ? (
            <span
              className="absolute -top-1 h-3.5 w-[3px] -translate-x-1/2 rounded-sm bg-foreground"
              style={{ left: `${rangePosition(price, low, high)}%` }}
              data-testid="day-marker"
            />
          ) : null}
        </div>
        <div className="flex justify-between text-[13px] leading-[18px] font-semibold tabular-nums">
          <span data-testid="day-low">{formatPrice(low)}</span>
          <span data-testid="day-high">{formatPrice(high)}</span>
        </div>
      </div>
      <dl className="m-0">
        <Row label="Volume" value={formatVolume(volume)} testId="volume" />
        <Row label="Average volume" value={formatVolume(average)} testId="average-volume" />
        <Row label="Previous close" value={formatPrice(previousClose)} testId="previous-close" />
        <Row label="Market cap" value={formatMarketCap(stock?.marketCap)} testId="market-cap" />
      </dl>
    </div>
  );
});

/** The panel next to the chart: the live price, then the day's figures. */
export function PricePanel({ symbol, stock }: { symbol: string; stock: Stock | undefined }) {
  return (
    <section
      aria-label="Price"
      className="flex flex-col gap-5 rounded-2xl border border-border bg-card p-4"
    >
      {stock ? <LivePrice symbol={symbol} /> : <PriceBlockEmpty />}
      <DayFigures symbol={symbol} stock={stock} />
    </section>
  );
}
