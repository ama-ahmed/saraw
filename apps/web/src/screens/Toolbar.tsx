import { cn } from 'cn';
import { PauseIcon, PlayIcon, SearchIcon } from 'lucide-react';
import type { RefObject } from 'react';
import { Button } from '@/components/ui/button.tsx';
import { InputGroup, InputGroupAddon, InputGroupInput } from '@/components/ui/input-group.tsx';
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select.tsx';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group.tsx';
import { formatCount } from '@/lib/format.ts';
import type { Sort } from '@/list/order.ts';
import { useIsDesktop } from '@/list/useIsDesktop.ts';
import { useMarket, usePaused, useRowsPerTick, useTickRate } from '@/market/market.tsx';
import { STOCK_COUNTS, type StockCount } from '@/stocks/stockCount.ts';
import { BreadthPills } from './BreadthPills.tsx';
import { StatsReadout } from './StatsReadout.tsx';

export const TICK_RATES = [1, 10, 30, 60] as const;
export const ROWS_PER_TICK = [5, 20, 50] as const;

const SORT_OPTIONS: Array<{ value: string; label: string; sort: Sort }> = [
  { value: 'symbol-asc', label: 'Symbol, A to Z', sort: { key: 'symbol', direction: 'asc' } },
  { value: 'symbol-desc', label: 'Symbol, Z to A', sort: { key: 'symbol', direction: 'desc' } },
  { value: 'sector-asc', label: 'Sector, A to Z', sort: { key: 'sector', direction: 'asc' } },
  { value: 'sector-desc', label: 'Sector, Z to A', sort: { key: 'sector', direction: 'desc' } },
  ...(
    [
      ['price', 'Price'],
      ['change', 'Change'],
      ['changePercent', 'Change %'],
    ] as const
  ).flatMap(([key, name]) => [
    {
      value: `${key}-desc`,
      label: `${name}, high to low`,
      sort: { key, direction: 'desc' } as const,
    },
    {
      value: `${key}-asc`,
      label: `${name}, low to high`,
      sort: { key, direction: 'asc' } as const,
    },
  ]),
];

const LABEL = 'text-[15px] text-muted-foreground';
const OPTION =
  'h-10 min-w-10 font-semibold tabular-nums data-pressed:bg-primary data-pressed:text-primary-foreground sm:h-8 sm:min-w-9';

/** The rate in effect, picked from 1, 10, 30 and 60. Picking the selected one does nothing. */
export function TickRateControl({ className }: { className?: string }) {
  const rate = useTickRate();
  const { setTickRate } = useMarket();
  return (
    <div className={cn('flex items-center justify-between gap-3', className)}>
      <span id="tick-rate-label" className={LABEL}>
        Updates per second
      </span>
      <ToggleGroup
        aria-labelledby="tick-rate-label"
        variant="outline"
        spacing={0}
        value={rate === null ? [] : [String(rate)]}
        onValueChange={(value) => {
          const next = value[0];
          if (next !== undefined) setTickRate(Number(next));
        }}
      >
        {TICK_RATES.map((option) => (
          <ToggleGroupItem key={option} value={String(option)} className={OPTION}>
            {option}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
    </div>
  );
}

/** The share of the visible rows each update batch may carry: 5 %, 20 % or 50 %. */
export function RowsPerTickControl({ className }: { className?: string }) {
  const rows = useRowsPerTick();
  const { setRowsPerTick } = useMarket();
  return (
    <div className={cn('flex flex-wrap items-center gap-x-3 gap-y-2', className)}>
      <span id="rows-per-tick-label" className={LABEL}>
        Rows per tick
      </span>
      <ToggleGroup
        aria-labelledby="rows-per-tick-label"
        variant="outline"
        spacing={0}
        value={[String(rows)]}
        onValueChange={(value) => {
          const next = value[0];
          if (next !== undefined) setRowsPerTick(Number(next));
        }}
      >
        {ROWS_PER_TICK.map((option) => (
          <ToggleGroupItem key={option} value={String(option)} className={OPTION}>
            {option}%
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
    </div>
  );
}

/** Stops the price updates of the connection, or starts them again. */
export function PauseButton() {
  const paused = usePaused();
  const { setPaused } = useMarket();
  return (
    <Button
      type="button"
      variant={paused ? 'default' : 'outline'}
      onClick={() => setPaused(!paused)}
      className={cn(
        'h-10 w-[6.25rem] gap-1.5 px-2.5 text-[15px] font-semibold sm:h-8 sm:w-28 sm:gap-2 sm:px-3',
        paused && 'bg-primary text-primary-foreground hover:bg-primary disabled:opacity-100',
      )}
    >
      {paused ? <PlayIcon aria-hidden="true" /> : <PauseIcon aria-hidden="true" />}
      {paused ? 'Resume' : 'Pause'}
    </Button>
  );
}

export interface ToolbarProps {
  search: string;
  onSearch: (value: string) => void;
  searchRef: RefObject<HTMLInputElement | null>;
  sort: Sort;
  onSortChange: (sort: Sort) => void;
  stockCount: StockCount;
  onStockCountChange: (count: StockCount) => void;
}

export function Toolbar({
  search,
  onSearch,
  searchRef,
  sort,
  onSortChange,
  stockCount,
  onStockCountChange,
}: ToolbarProps) {
  const desktop = useIsDesktop();
  return (
    <div className="mb-4 grid grid-cols-1 gap-3 sm:flex sm:flex-wrap sm:items-center sm:gap-x-4 sm:gap-y-3">
      <div className="sm:min-w-[220px] sm:max-w-sm sm:flex-1">
        <label htmlFor="stock-search" className="sr-only">
          Search stocks
        </label>
        <InputGroup className="h-10 bg-card sm:h-9">
          <InputGroupAddon>
            <SearchIcon aria-hidden="true" />
          </InputGroupAddon>
          <InputGroupInput
            id="stock-search"
            ref={searchRef}
            value={search}
            onChange={(event) => onSearch(event.target.value)}
            placeholder="Search by name or symbol"
            autoComplete="off"
            spellCheck={false}
            enterKeyHint="search"
            className="-my-px h-[calc(100%+2px)] text-[15px] sm:my-0 sm:h-full"
          />
        </InputGroup>
      </div>
      <div className="flex items-center justify-between gap-3 sm:contents">
        {desktop ? null : (
          <NativeSelect
            aria-label="Sort stocks"
            value={`${sort.key}-${sort.direction}`}
            onChange={(event) => {
              const option = SORT_OPTIONS.find((o) => o.value === event.target.value);
              if (option) onSortChange(option.sort);
            }}
            className="min-w-0 flex-1 [&_select]:h-10 [&_select]:bg-card [&_select]:text-[15px]"
          >
            {SORT_OPTIONS.map((option) => (
              <NativeSelectOption key={option.value} value={option.value}>
                {option.label}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        )}
        <div className="flex shrink-0 items-center gap-3">
          <label htmlFor="stock-count" className={LABEL}>
            Stocks
          </label>
          <NativeSelect
            id="stock-count"
            value={String(stockCount)}
            onChange={(event) => {
              const next = STOCK_COUNTS.find((c) => String(c) === event.target.value);
              if (next !== undefined) onStockCountChange(next);
            }}
            className="[&_select]:h-10 [&_select]:bg-card [&_select]:text-[15px] sm:[&_select]:h-8 sm:[&_select]:text-sm"
          >
            {STOCK_COUNTS.map((option) => (
              <NativeSelectOption key={option} value={String(option)}>
                {formatCount(option)}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-3 sm:contents">
        <PauseButton />
        <RowsPerTickControl className="sm:ml-auto" />
      </div>
      <TickRateControl className="sm:basis-full sm:justify-end" />
      <div className="flex flex-col gap-3 sm:basis-full sm:flex-row sm:items-center sm:justify-between sm:gap-x-6">
        <StatsReadout />
        <div className="sm:order-first">
          <BreadthPills />
        </div>
      </div>
    </div>
  );
}
