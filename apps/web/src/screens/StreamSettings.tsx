import { SlidersHorizontalIcon, XIcon } from 'lucide-react';
import { useRef } from 'react';
import { Button } from '@/components/ui/button.tsx';
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select.tsx';
import {
  Sheet,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from '@/components/ui/sheet.tsx';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group.tsx';
import { formatCount } from '@/lib/format.ts';
import { cn } from '@/lib/utils.ts';
import { useMarket, useRowsPerTick, useTickRate } from '@/market/market.tsx';
import { STOCK_COUNTS, type StockCount } from '@/stocks/stockCount.ts';

export const TICK_RATES = [1, 10, 30, 60] as const;
export const ROWS_PER_TICK = [5, 20, 50] as const;

const LABEL = 'text-sm leading-5 font-semibold text-foreground';
const HELP = 'text-[13px] leading-[18px] text-muted-foreground';
const OPTION =
  'h-10 min-w-12 font-semibold tabular-nums data-pressed:bg-primary data-pressed:text-primary-foreground';

/** The rate in effect, picked from 1, 10, 30 and 60. Picking the selected one does nothing. */
export function TickRateControl({ className }: { className?: string }) {
  const rate = useTickRate();
  const { setTickRate } = useMarket();
  return (
    <div className={cn('flex flex-col gap-2', className)}>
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
      <p className={cn(HELP, '-mt-1')}>How often prices arrive.</p>
    </div>
  );
}

/** The share of the visible rows each update batch may carry: 5 %, 20 % or 50 %. */
export function RowsPerTickControl({ className }: { className?: string }) {
  const rows = useRowsPerTick();
  const { setRowsPerTick } = useMarket();
  return (
    <div className={cn('flex flex-col gap-2', className)}>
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
      <p className={cn(HELP, '-mt-1')}>The share of subscribed rows each update can change.</p>
    </div>
  );
}

function StockCountControl({
  stockCount,
  onChange,
  selectRef,
}: {
  stockCount: StockCount;
  onChange: (count: StockCount) => void;
  selectRef: React.RefObject<HTMLSelectElement | null>;
}) {
  return (
    <div className="flex flex-col gap-2">
      <label htmlFor="stock-count" className={LABEL}>
        Stocks
      </label>
      <NativeSelect
        id="stock-count"
        ref={selectRef}
        value={String(stockCount)}
        onChange={(event) => {
          const next = STOCK_COUNTS.find((c) => String(c) === event.target.value);
          if (next !== undefined) onChange(next);
        }}
        className="w-full [&_select]:h-10 [&_select]:bg-card [&_select]:text-[15px] [&_select]:tabular-nums"
      >
        {STOCK_COUNTS.map((option) => (
          <NativeSelectOption key={option} value={String(option)}>
            {formatCount(option)}
          </NativeSelectOption>
        ))}
      </NativeSelect>
      <p className={cn(HELP, '-mt-0')}>How many stocks the list holds.</p>
    </div>
  );
}

/** `151 stocks · 10/s · 20%`: the setup, readable with the panel closed. */
export function settingsSummary(stockCount: number, rate: number | null, rows: number): string {
  return `${formatCount(stockCount)} stocks · ${rate === null ? '—' : rate}/s · ${rows}%`;
}

/**
 * The "Stream settings" button and the side panel it opens: Stocks, Rows per tick and Updates
 * per second, each applied at once. The panel is modal; focus returns to the button on close.
 */
export function StreamSettings({
  stockCount,
  onStockCountChange,
}: {
  stockCount: StockCount;
  onStockCountChange: (count: StockCount) => void;
}) {
  const rate = useTickRate();
  const rows = useRowsPerTick();
  const selectRef = useRef<HTMLSelectElement>(null);
  const values = settingsSummary(stockCount, rate, rows);
  return (
    <Sheet>
      <SheetTrigger
        render={
          <Button
            type="button"
            variant="outline"
            aria-label={`Stream settings, ${formatCount(stockCount)} stocks, ${rate === null ? 'unknown' : rate} updates per second, ${rows}% rows per tick`}
            className="h-10 w-full justify-start gap-2 px-3 text-[15px] font-semibold sm:h-8 sm:w-auto sm:px-2.5 sm:text-sm"
          />
        }
      >
        <SlidersHorizontalIcon aria-hidden="true" />
        <span>Stream settings</span>
        <span aria-hidden="true" className="h-4 w-px bg-border" />
        <span data-slot="stream-values" className="font-normal text-muted-foreground tabular-nums">
          {values}
        </span>
      </SheetTrigger>
      <SheetContent
        showCloseButton={false}
        initialFocus={selectRef}
        className="gap-6 border-l border-border bg-card p-6 data-[side=right]:w-full data-[side=right]:sm:w-[360px] data-[side=right]:sm:max-w-[360px]"
      >
        <SheetHeader className="gap-1 p-0">
          <div className="flex items-start justify-between gap-3">
            <SheetTitle className="text-lg leading-[26px] font-bold">Stream settings</SheetTitle>
            <SheetClose
              render={
                <Button type="button" variant="ghost" className="-mt-1 -mr-2 size-10 shrink-0" />
              }
            >
              <XIcon aria-hidden="true" className="size-5" />
              <span className="sr-only">Close</span>
            </SheetClose>
          </div>
          <SheetDescription className="text-sm leading-5">
            For stress tests. Changes apply at once.
          </SheetDescription>
        </SheetHeader>
        <StockCountControl
          stockCount={stockCount}
          onChange={onStockCountChange}
          selectRef={selectRef}
        />
        <RowsPerTickControl />
        <TickRateControl />
      </SheetContent>
    </Sheet>
  );
}
