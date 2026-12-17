import { SearchIcon } from 'lucide-react';
import type { RefObject } from 'react';
import { InputGroup, InputGroupAddon, InputGroupInput } from '@/components/ui/input-group.tsx';
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select.tsx';
import { Toggle } from '@/components/ui/toggle.tsx';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group.tsx';
import type { Sort } from '@/list/order.ts';
import { useIsDesktop } from '@/list/useIsDesktop.ts';
import { useMarket, useTickRate } from '@/market/market.tsx';

export const TICK_RATES = [1, 10, 30, 60] as const;

const SORT_OPTIONS: Array<{ value: string; label: string; sort: Sort }> = [
  { value: 'symbol-asc', label: 'Symbol, A to Z', sort: { key: 'symbol', direction: 'asc' } },
  { value: 'symbol-desc', label: 'Symbol, Z to A', sort: { key: 'symbol', direction: 'desc' } },
  { value: 'sector-asc', label: 'Sector, A to Z', sort: { key: 'sector', direction: 'asc' } },
  { value: 'sector-desc', label: 'Sector, Z to A', sort: { key: 'sector', direction: 'desc' } },
];

/** The rate in effect, picked from 1, 10, 30 and 60. Picking the selected one does nothing. */
export function TickRateControl() {
  const rate = useTickRate();
  const { setTickRate } = useMarket();
  return (
    <div className="flex items-center justify-between gap-3">
      <span id="tick-rate-label" className="text-[15px] text-muted-foreground">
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
          <ToggleGroupItem
            key={option}
            value={String(option)}
            className="h-10 min-w-10 font-semibold tabular-nums data-pressed:bg-primary data-pressed:text-primary-foreground sm:h-8 sm:min-w-9"
          >
            {option}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
    </div>
  );
}

export interface ToolbarProps {
  search: string;
  onSearch: (value: string) => void;
  searchRef: RefObject<HTMLInputElement | null>;
  sort: Sort;
  onSortChange: (sort: Sort) => void;
  statsOn: boolean;
  onStatsChange: (on: boolean) => void;
}

export function Toolbar({
  search,
  onSearch,
  searchRef,
  sort,
  onSortChange,
  statsOn,
  onStatsChange,
}: ToolbarProps) {
  const desktop = useIsDesktop();
  const statsToggle = (
    <Toggle
      variant="outline"
      pressed={statsOn}
      onPressedChange={onStatsChange}
      className="h-10 px-3 font-semibold sm:h-8 data-pressed:bg-foreground data-pressed:text-background"
    >
      Stats
    </Toggle>
  );
  return (
    <div className="mt-6 mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between sm:gap-6">
      <div className="flex flex-col gap-3 sm:w-full sm:max-w-sm">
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
        {desktop ? null : (
          <div className="flex items-center justify-between gap-3">
            <NativeSelect
              aria-label="Sort stocks"
              value={`${sort.key}-${sort.direction}`}
              onChange={(event) => {
                const option = SORT_OPTIONS.find((o) => o.value === event.target.value);
                if (option) onSortChange(option.sort);
              }}
              className="[&_select]:h-10 [&_select]:bg-card [&_select]:text-[15px]"
            >
              {SORT_OPTIONS.map((option) => (
                <NativeSelectOption key={option.value} value={option.value}>
                  {option.label}
                </NativeSelectOption>
              ))}
            </NativeSelect>
            {statsToggle}
          </div>
        )}
      </div>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:gap-4">
        <TickRateControl />
        {desktop ? statsToggle : null}
      </div>
    </div>
  );
}
