import { memo, useMemo } from 'react';
import { formatChangePercent, MISSING } from '@/lib/format.ts';
import { cn } from '@/lib/utils.ts';
import { useSummary } from '@/market/market.tsx';
import type { SectorSummary } from '@/market/protocol/schemas.ts';

/** Averages closer to zero than this are flat: no bar, no direction. */
const FLAT = 0.005;
/** The bar scale never goes below this, so a calm day does not stretch tiny moves. */
const MIN_SCALE = 0.2;

type Direction = 'up' | 'down' | 'flat';

export function directionOf(changePercent: number | undefined): Direction {
  if (changePercent === undefined || Math.abs(changePercent) < FLAT) return 'flat';
  return changePercent > 0 ? 'up' : 'down';
}

/** Half-track width of a bar, in percent of the track, for an average on a given scale. */
export function barWidth(changePercent: number | undefined, scale: number): number {
  if (directionOf(changePercent) === 'flat') return 0;
  return Math.min(50, (Math.abs(changePercent as number) / Math.max(scale, MIN_SCALE)) * 50);
}

/** Read after the visible sector name, in place of the bar and the symbols. */
function rowDescription(figures: SectorSummary | undefined): string {
  if (!figures) return ', no figures yet';
  const direction = directionOf(figures.changePercent);
  const text =
    direction === 'flat'
      ? 'unchanged on average'
      : `${direction} ${Math.abs(figures.changePercent).toFixed(2)}% on average`;
  return `, ${text}, ${figures.advancing} up, ${figures.declining} down`;
}

const VALUE: Record<Direction, string> = {
  up: 'text-gain',
  down: 'text-loss',
  flat: 'text-muted-foreground',
};

function Row({
  sector,
  figures,
  scale,
  pressed,
  onPress,
}: {
  sector: string;
  figures: SectorSummary | undefined;
  scale: number;
  pressed: boolean;
  onPress: (sector: string) => void;
}) {
  const direction = directionOf(figures?.changePercent);
  const width = barWidth(figures?.changePercent, scale);
  return (
    <button
      type="button"
      aria-pressed={pressed}
      onClick={() => onPress(sector)}
      data-direction={direction}
      className={cn(
        'relative grid h-10 w-full grid-cols-[minmax(0,1fr)_48px_60px_56px] items-center gap-2.5 lg:grid-cols-[minmax(0,158px)_minmax(40px,1fr)_58px_56px] lg:gap-2.5 rounded-md px-2.5 text-left text-[13px] leading-[18px] outline-none hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-solid focus-visible:outline-ring lg:h-[22px]',
        pressed &&
          'bg-primary/10 outline-2 outline-offset-1 outline-solid outline-primary hover:bg-primary/10',
      )}
    >
      {/* Named by its visible sector name and a spoken sentence (no aria-label), so the name
          holds what the screen shows; the bar and the figures are drawn for the eye only. */}
      <span className="line-clamp-2 leading-4 font-semibold lg:block lg:truncate lg:leading-[18px]">
        {sector}
      </span>
      <span aria-hidden="true" className="relative h-2.5" data-slot="sector-bar">
        <span className="absolute -inset-y-1 left-1/2 w-px bg-line-strong" />
        {width > 0 ? (
          <span
            className={cn(
              'absolute inset-y-0 rounded-[3px]',
              direction === 'up' ? 'bg-gain' : 'bg-loss',
            )}
            style={
              direction === 'up'
                ? { left: '50%', width: `${width}%` }
                : { right: '50%', width: `${width}%` }
            }
          />
        ) : null}
      </span>
      <span
        aria-hidden="true"
        className={cn('text-right font-bold tabular-nums', VALUE[direction])}
      >
        {figures ? formatChangePercent(figures.changePercent) : MISSING}
      </span>
      <span
        aria-hidden="true"
        className="text-right text-xs leading-4 whitespace-nowrap text-muted-foreground tabular-nums"
      >
        {figures ? `▲${figures.advancing} ▼${figures.declining}` : MISSING}
      </span>
      <span className="sr-only">{rowDescription(figures)}</span>
    </button>
  );
}

/**
 * One row per sector of the chosen list, A to Z and never re-ordered by the figures: a bar from
 * a centre line (right for a rise, left for a fall), the average change and the up and down
 * counts from the latest `summary`. Two columns from 1,024 px, three from 1,280 px. Pressing a
 * row filters.
 */
export const SectorBars = memo(function SectorBars({
  stockCount,
  sectors,
  selected,
  onSelect,
}: {
  stockCount: number;
  /** The sectors of the loaded list, A to Z. */
  sectors: readonly string[];
  selected: string | null;
  onSelect: (sector: string | null) => void;
}) {
  const latest = useSummary();
  const summary = latest && latest.count === stockCount ? latest : null;
  const { rows, scale } = useMemo(() => {
    const figures = new Map(summary?.sectors.map((s) => [s.sector, s]));
    const names = [...new Set([...sectors, ...figures.keys()])].sort((a, b) => a.localeCompare(b));
    const rows = names.map((sector) => ({ sector, figures: figures.get(sector) }));
    return {
      rows,
      scale: Math.max(0, ...rows.map((r) => Math.abs(r.figures?.changePercent ?? 0))),
    };
  }, [summary, sectors]);
  const press = (sector: string) => onSelect(selected === sector ? null : sector);
  return (
    <div>
      <div className="flex flex-col gap-0.5 sm:flex-row sm:items-baseline sm:justify-between sm:gap-4">
        <h2 className="m-0 text-[15px] leading-5 font-bold">Sectors today</h2>
        <p className="m-0 text-[13px] leading-[18px] text-muted-foreground">
          Average change of each sector's stocks, A to Z. Pick one to filter the table.
        </p>
      </div>
      {/* biome-ignore lint/a11y/useSemanticElements: a fieldset would add a legend and a border to a list of buttons */}
      <div
        role="group"
        aria-label="Sectors today"
        // Filled column by column, so A to Z reads down the first column, then the next: one
        // column on a phone, two from 1,024 px, three from 1,280 px: 4 rows of 24 px, a little
        // shorter than the row of tiles it replaced, so the table keeps its height.
        style={
          {
            '--rows-2': Math.ceil(rows.length / 2),
            '--rows-3': Math.ceil(rows.length / 3),
          } as React.CSSProperties
        }
        className="mt-1 grid gap-x-6 rounded-xl border border-border bg-card px-1.5 py-0.5 lg:grid-flow-col lg:grid-cols-2 lg:grid-rows-[repeat(var(--rows-2),auto)] xl:grid-cols-3 xl:grid-rows-[repeat(var(--rows-3),auto)]"
      >
        {rows.map(({ sector, figures }) => (
          <Row
            key={sector}
            sector={sector}
            figures={figures}
            scale={scale}
            pressed={selected === sector}
            onPress={press}
          />
        ))}
      </div>
    </div>
  );
});
