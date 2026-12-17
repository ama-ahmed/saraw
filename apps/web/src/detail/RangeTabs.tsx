import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs.tsx';
import { DEFAULT_RANGE, RANGES, Range } from '@/market/protocol/history.ts';

/** The range in an address's query, and whether an unusable `range` has to be removed from it. */
export function readRange(search: string): { range: Range; dirty: boolean } {
  const raw = new URLSearchParams(search).getAll('range');
  if (raw.length === 0) return { range: DEFAULT_RANGE, dirty: false };
  const parsed = Range.safeParse(raw[0]);
  if (parsed.success && raw.length === 1) return { range: parsed.data, dirty: false };
  return { range: parsed.success ? parsed.data : DEFAULT_RANGE, dirty: true };
}

export function RangeTabs({ range, onChange }: { range: Range; onChange: (range: Range) => void }) {
  return (
    <Tabs
      value={range}
      onValueChange={(value) => {
        const parsed = Range.safeParse(value);
        if (parsed.success) onChange(parsed.data);
      }}
      className="mt-6"
    >
      <TabsList
        aria-label="Price range"
        activateOnFocus
        className="w-full group-data-horizontal/tabs:h-10 sm:w-fit sm:group-data-horizontal/tabs:h-8"
      >
        {RANGES.map((value) => (
          <TabsTrigger
            key={value}
            value={value}
            className="min-w-14 px-4 text-[15px] font-semibold text-muted-foreground data-active:border-input data-active:bg-card data-active:text-foreground"
          >
            {value}
          </TabsTrigger>
        ))}
      </TabsList>
    </Tabs>
  );
}
