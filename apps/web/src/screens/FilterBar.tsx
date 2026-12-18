import { SearchIcon, XIcon } from 'lucide-react';
import type { RefObject } from 'react';
import { InputGroup, InputGroupAddon, InputGroupInput } from '@/components/ui/input-group.tsx';
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select.tsx';
import type { Sort } from '@/list/order.ts';
import { sectorStyle } from '@/list/sector.ts';
import { useIsDesktop } from '@/list/useIsDesktop.ts';
import { type MarketsViewName, ViewSwitch } from './ViewSwitch.tsx';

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
      ['volume', 'Volume'],
      ['marketCap', 'Market cap'],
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

const SELECT = '[&_select]:h-10 [&_select]:bg-card [&_select]:text-[15px] sm:[&_select]:h-9';

export interface FilterBarProps {
  view: MarketsViewName;
  onViewChange: (view: MarketsViewName) => void;
  search: string;
  onSearch: (value: string) => void;
  searchRef: RefObject<HTMLInputElement | null>;
  sort: Sort;
  onSortChange: (sort: Sort) => void;
  /** The sectors of the loaded list, A to Z. */
  sectors: readonly string[];
  sector: string | null;
  onSectorChange: (sector: string | null) => void;
}

/** All | Watchlist, search, the Sector select and its chip; on a phone also the sort select. */
export function FilterBar({
  view,
  onViewChange,
  search,
  onSearch,
  searchRef,
  sort,
  onSortChange,
  sectors,
  sector,
  onSectorChange,
}: FilterBarProps) {
  const desktop = useIsDesktop();
  return (
    <div className="flex flex-none flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:gap-x-3">
      <ViewSwitch view={view} onChange={onViewChange} />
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
      <div className="flex items-center gap-3">
        {desktop ? null : (
          <NativeSelect
            aria-label="Sort stocks"
            value={`${sort.key}-${sort.direction}`}
            onChange={(event) => {
              const option = SORT_OPTIONS.find((o) => o.value === event.target.value);
              if (option) onSortChange(option.sort);
            }}
            className={`min-w-0 flex-1 ${SELECT}`}
          >
            {SORT_OPTIONS.map((option) => (
              <NativeSelectOption key={option.value} value={option.value}>
                {option.label}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        )}
        {desktop ? (
          <label
            htmlFor="sector-filter"
            className="text-[13px] leading-[18px] text-muted-foreground"
          >
            Sector
          </label>
        ) : null}
        <NativeSelect
          id="sector-filter"
          aria-label={desktop ? undefined : 'Sector'}
          value={sector ?? ''}
          onChange={(event) =>
            onSectorChange(event.target.value === '' ? null : event.target.value)
          }
          className={`min-w-0 flex-1 sm:min-w-[180px] sm:flex-none ${SELECT}`}
        >
          <NativeSelectOption value="">All sectors</NativeSelectOption>
          {sectors.map((name) => (
            <NativeSelectOption key={name} value={name}>
              {name}
            </NativeSelectOption>
          ))}
        </NativeSelect>
      </div>
      {sector !== null ? (
        <button
          type="button"
          onClick={() => onSectorChange(null)}
          aria-label={`Remove sector filter ${sector}`}
          style={sectorStyle(sector)}
          className="inline-flex h-10 w-fit items-center gap-1.5 rounded-full px-3.5 text-[13px] leading-5 font-semibold sm:h-8"
        >
          {sector}
          <XIcon aria-hidden="true" className="size-3.5" />
        </button>
      ) : null}
    </div>
  );
}
