import { memo, useMemo } from 'react';
import { formatChangePercent, MISSING } from '@/lib/format.ts';
import { cn } from '@/lib/utils.ts';
import { useSummary } from '@/market/market.tsx';
import type { SectorSummary } from '@/market/protocol/schemas.ts';

type Heat = 'none' | 'mild-up' | 'strong-up' | 'mild-down' | 'strong-down';

/** The tile's colour class by the size and direction of the average change. */
export function heatOf(changePercent: number | undefined): Heat {
  if (changePercent === undefined || Math.abs(changePercent) < 0.05) return 'none';
  if (changePercent > 0) return changePercent > 0.5 ? 'strong-up' : 'mild-up';
  return changePercent < -0.5 ? 'strong-down' : 'mild-down';
}

const HEAT: Record<Heat, string> = {
  none: 'border border-border bg-card text-foreground',
  'mild-up': 'bg-gain-tint text-foreground',
  'strong-up': 'bg-gain text-white',
  'mild-down': 'bg-loss-tint text-foreground',
  'strong-down': 'bg-loss text-white',
};

const HEAT_VALUE: Record<Heat, string> = {
  none: 'text-muted-foreground',
  'mild-up': 'text-gain',
  'strong-up': 'text-white',
  'mild-down': 'text-loss',
  'strong-down': 'text-white',
};

const HEAT_COUNTS: Record<Heat, string> = {
  none: 'text-muted-foreground',
  'mild-up': 'text-muted-foreground',
  'strong-up': 'text-white',
  'mild-down': 'text-muted-foreground',
  'strong-down': 'text-white',
};

/** Read after the visible sector name, in place of the figures' symbols. */
function tileDescription(figures: SectorSummary | undefined): string {
  if (!figures) return `, no figures yet`;
  const change = Math.abs(figures.changePercent);
  const text = `${change.toFixed(2)}%`;
  const direction =
    heatOf(figures.changePercent) === 'none'
      ? 'unchanged on average'
      : `${figures.changePercent > 0 ? 'up' : 'down'} ${text} on average`;
  return `, ${direction}, ${figures.advancing} up, ${figures.declining} down`;
}

function Tile({
  sector,
  figures,
  pressed,
  onPress,
}: {
  sector: string;
  figures: SectorSummary | undefined;
  pressed: boolean;
  onPress: (sector: string) => void;
}) {
  const heat = heatOf(figures?.changePercent);
  return (
    <button
      type="button"
      aria-pressed={pressed}
      onClick={() => onPress(sector)}
      data-heat={heat}
      className={cn(
        'relative flex min-h-[84px] w-[148px] shrink-0 snap-start flex-col justify-between rounded-xl px-3.5 py-3 text-left outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-solid focus-visible:outline-ring sm:w-40',
        HEAT[heat],
        heat === 'none' && 'hover:border-line-strong',
        pressed && 'outline-2 outline-offset-2 outline-solid outline-primary',
      )}
    >
      {/* Named by its visible sector name and a spoken sentence (no aria-label), so the name
          holds what the screen shows; the figures are drawn for the eye only. */}
      <span className="line-clamp-2 text-[13px] leading-[18px] font-semibold">{sector}</span>
      <span aria-hidden="true" className="flex items-baseline justify-between gap-2">
        <span className={cn('text-xl leading-6 font-bold tabular-nums', HEAT_VALUE[heat])}>
          {figures ? formatChangePercent(figures.changePercent) : MISSING}
        </span>
        <span
          className={cn(
            'text-xs leading-4 font-semibold whitespace-nowrap tabular-nums',
            HEAT_COUNTS[heat],
          )}
        >
          {figures ? `▲ ${figures.advancing}  ▼ ${figures.declining}` : MISSING}
        </span>
      </span>
      <span className="sr-only">{tileDescription(figures)}</span>
    </button>
  );
}

/**
 * One tile per sector of the chosen list, from the latest `summary` in its order (best first);
 * before one arrives, the list's sectors A to Z with no figures. Pressing a tile filters.
 */
export const SectorTiles = memo(function SectorTiles({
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
  const tiles = useMemo(
    () =>
      summary
        ? summary.sectors.map((figures) => ({ sector: figures.sector, figures }))
        : sectors.map((sector) => ({ sector, figures: undefined })),
    [summary, sectors],
  );
  const press = (sector: string) => onSelect(selected === sector ? null : sector);
  return (
    <div>
      <div className="flex flex-col gap-0.5 sm:flex-row sm:items-baseline sm:justify-between sm:gap-4">
        <h2 className="m-0 text-[15px] leading-5 font-bold">Sectors today</h2>
        <p className="m-0 text-[13px] leading-[18px] text-muted-foreground">
          Average change of each sector's stocks. Pick one to filter the table.
        </p>
      </div>
      {/* biome-ignore lint/a11y/useSemanticElements: a fieldset would add a legend and a border to a scrolling row of buttons */}
      <div
        role="group"
        aria-label="Sectors today"
        className="-mx-1 mt-1.5 flex snap-x snap-proximity gap-3 overflow-x-auto px-1 pt-1 pb-3 [scrollbar-width:thin]"
      >
        {tiles.map(({ sector, figures }) => (
          <Tile
            key={sector}
            sector={sector}
            figures={figures}
            pressed={selected === sector}
            onPress={press}
          />
        ))}
      </div>
    </div>
  );
});
