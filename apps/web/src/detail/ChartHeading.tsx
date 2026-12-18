import type { UseQueryResult } from '@tanstack/react-query';
import { direction, formatChangePercent, MISSING } from '@/lib/format.ts';
import { cn } from '@/lib/utils.ts';
import { useQuote } from '@/market/market.tsx';
import type { History, Range } from '@/market/protocol/history.ts';
import { baseOfPoints, rangeFigures } from './rangeFigures.ts';
import { RANGE_WORDS } from './summary.ts';

export const CHART_HEADING_ID = 'chart-heading';

/**
 * "AAPL over the past day −0.35%": the same change as the selected range card, following the
 * live price. A leaf: a tick re-renders this line only.
 */
export function ChartHeading({
  symbol,
  range,
  history,
}: {
  symbol: string;
  range: Range;
  history: UseQueryResult<History>;
}) {
  const quote = useQuote(symbol, { retain: false });
  const points = history.data?.range === range ? history.data.points : undefined;
  const figures = points ? rangeFigures(baseOfPoints(points), quote?.price) : null;
  const dir = direction(figures?.change);
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
      <h2 id={CHART_HEADING_ID} className="text-[15px] leading-5 font-bold">
        {symbol} over the past {RANGE_WORDS[range]}{' '}
        <span
          className={cn(
            'tabular-nums',
            figures && dir === 'up' && 'text-gain',
            figures && dir === 'down' && 'text-loss',
            (!figures || dir === 'flat') && 'text-muted-foreground',
          )}
          data-testid="chart-change"
        >
          {figures ? formatChangePercent(figures.change) : MISSING}
        </span>
      </h2>
      <p className="text-[13px] leading-[18px] text-muted-foreground">
        High and low marked on the line
      </p>
    </div>
  );
}
