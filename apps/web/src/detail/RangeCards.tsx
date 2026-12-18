import { useQuery } from '@tanstack/react-query';
import { memo } from 'react';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs.tsx';
import { direction, formatChangePercent, formatPrice, MISSING } from '@/lib/format.ts';
import { cn } from '@/lib/utils.ts';
import { useQuote } from '@/market/market.tsx';
import { DEFAULT_RANGE, RANGES, Range } from '@/market/protocol/history.ts';
import { historyQuery } from './historyQuery.ts';
import { RANGE_NAMES, rangeFigures } from './rangeFigures.ts';

/** The range in an address's query, and whether an unusable `range` has to be removed from it. */
export function readRange(search: string): { range: Range; dirty: boolean } {
  const raw = new URLSearchParams(search).getAll('range');
  if (raw.length === 0) return { range: DEFAULT_RANGE, dirty: false };
  const parsed = Range.safeParse(raw[0]);
  if (parsed.success && raw.length === 1) return { range: parsed.data, dirty: false };
  return { range: parsed.success ? parsed.data : DEFAULT_RANGE, dirty: true };
}

/**
 * One card's figures. It asks for its range's history (the chart shares the query) and follows
 * the live price itself, so a tick re-renders the four cards' figures, not the page.
 */
const CardFigures = memo(function CardFigures({
  symbol,
  range,
  enabled,
}: {
  symbol: string;
  range: Range;
  enabled: boolean;
}) {
  const history = useQuery(historyQuery(symbol, range, enabled));
  const quote = useQuote(symbol, { retain: false });
  const points = history.data?.range === range ? history.data.points : undefined;
  const figures = points ? rangeFigures(points, quote?.price) : null;
  const dir = direction(figures?.change);
  return (
    <>
      <span
        className={cn(
          'text-[20px] leading-6 font-bold tabular-nums',
          figures && dir === 'up' && 'text-gain',
          figures && dir === 'down' && 'text-loss',
          (!figures || dir === 'flat') && 'text-muted-foreground',
        )}
        data-testid="range-change"
      >
        {figures ? formatChangePercent(figures.change) : MISSING}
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
 * change and low to high, and picks the chart's range. The page asks for all four histories by
 * rendering the cards.
 */
export function RangeCards({
  symbol,
  range,
  enabled,
  onChange,
}: {
  symbol: string;
  range: Range;
  /** False while the stock is known not to exist: no history requests then. */
  enabled: boolean;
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
            <CardFigures symbol={symbol} range={value} enabled={enabled} />
          </TabsTrigger>
        ))}
      </TabsList>
    </Tabs>
  );
}
