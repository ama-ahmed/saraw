import { useQuery } from '@tanstack/react-query';
import { memo } from 'react';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs.tsx';
import { direction, formatChangePercent, formatPrice, MISSING } from '@/lib/format.ts';
import { cn } from '@/lib/utils.ts';
import { useQuote } from '@/market/market.tsx';
import { DEFAULT_RANGE, RANGES, Range } from '@/market/protocol/history.ts';
import type { RangeFigures as SummaryRange } from '@/market/protocol/summary.ts';
import { historyQuery } from './historyQuery.ts';
import { baseOfPoints, RANGE_NAMES, rangeFigures } from './rangeFigures.ts';

/** The range in an address's query, and whether an unusable `range` has to be removed from it. */
export function readRange(search: string): { range: Range; dirty: boolean } {
  const raw = new URLSearchParams(search).getAll('range');
  if (raw.length === 0) return { range: DEFAULT_RANGE, dirty: false };
  const parsed = Range.safeParse(raw[0]);
  if (parsed.success && raw.length === 1) return { range: parsed.data, dirty: false };
  return { range: parsed.success ? parsed.data : DEFAULT_RANGE, dirty: true };
}

/**
 * One card's figures: the summary's range, or for the selected card its loaded history (the
 * chart's own query, so it matches the chart heading). It follows the live price itself, so a
 * tick re-renders the four cards' figures, not the page. Only the selected card's query may
 * fetch; the others only read the cache.
 */
const CardFigures = memo(function CardFigures({
  symbol,
  range,
  selected,
  summary,
}: {
  symbol: string;
  range: Range;
  selected: boolean;
  summary: SummaryRange | undefined;
}) {
  const history = useQuery(historyQuery(symbol, range, false));
  const quote = useQuote(symbol, { retain: false });
  const points = selected && history.data?.range === range ? history.data.points : undefined;
  const figures = rangeFigures(points ? baseOfPoints(points) : summary, quote?.price);
  const hasChange = figures !== null && Number.isFinite(figures.change);
  const dir = direction(hasChange ? figures.change : undefined);
  return (
    <>
      <span
        className={cn(
          'text-[20px] leading-6 font-bold tabular-nums',
          hasChange && dir === 'up' && 'text-gain',
          hasChange && dir === 'down' && 'text-loss',
          (!hasChange || dir === 'flat') && 'text-muted-foreground',
        )}
        data-testid="range-change"
      >
        {hasChange ? formatChangePercent(figures.change) : MISSING}
      </span>
      <span
        className="text-xs leading-4 text-muted-foreground tabular-nums"
        data-testid="range-span"
      >
        {figures ? `${formatPrice(figures.low)} – ${formatPrice(figures.high)}` : MISSING}
      </span>
    </>
  );
});

/**
 * The four range cards above the chart: a tab list named "Range". Each card shows its range's
 * change and low to high (from the stock's summary), and picks the chart's range.
 */
export function RangeCards({
  symbol,
  range,
  ranges,
  onChange,
}: {
  symbol: string;
  range: Range;
  /** Each range's figures from the summary; undefined until it arrives. */
  ranges: Partial<Record<Range, SummaryRange>> | undefined;
  onChange: (range: Range) => void;
}) {
  return (
    <Tabs
      value={range}
      onValueChange={(value) => {
        const parsed = Range.safeParse(value);
        if (parsed.success) onChange(parsed.data);
      }}
    >
      <TabsList
        aria-label="Range"
        activateOnFocus
        className="grid w-full grid-cols-2 gap-3 bg-transparent p-0 group-data-horizontal/tabs:h-auto sm:grid-cols-4"
      >
        {RANGES.map((value) => (
          <TabsTrigger
            key={value}
            value={value}
            className="h-auto min-h-[84px] flex-col items-start justify-start gap-1 rounded-xl border-border bg-card px-3.5 py-3 text-left whitespace-normal text-foreground hover:border-line-strong data-active:border-primary data-active:bg-primary/10 data-active:shadow-none"
          >
            <span className="text-xs leading-4 text-muted-foreground">{RANGE_NAMES[value]}</span>
            <CardFigures
              symbol={symbol}
              range={value}
              selected={value === range}
              summary={ranges?.[value]}
            />
          </TabsTrigger>
        ))}
      </TabsList>
    </Tabs>
  );
}
