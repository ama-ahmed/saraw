import { Badge } from '@/components/ui/badge.tsx';
import { formatCount, MISSING } from '@/lib/format.ts';
import { cn } from '@/lib/utils.ts';
import { useBreadth } from '@/market/market.tsx';

function Pill({
  direction,
  value,
  word,
}: {
  direction: 'up' | 'down';
  value: number | null;
  word: string;
}) {
  return (
    <Badge
      variant="outline"
      className={cn(
        'h-7 gap-1.5 border-transparent px-3 text-[13px] font-semibold tabular-nums',
        value === null && 'bg-muted text-muted-foreground',
        value !== null && direction === 'up' && 'bg-gain-tint text-gain',
        value !== null && direction === 'down' && 'bg-loss-tint text-loss',
      )}
    >
      <svg
        aria-hidden="true"
        viewBox="0 0 8 8"
        className="size-2 shrink-0"
        fill="currentColor"
        focusable="false"
      >
        {direction === 'up' ? <path d="M4 1 7.5 7h-7z" /> : <path d="M4 7 .5 1h7z" />}
      </svg>
      {value === null ? MISSING : formatCount(value)} {word}
    </Badge>
  );
}

/**
 * How many stocks of the chosen list are advancing and declining, from the server's `breadth`
 * messages. Reads the latest one itself, so the list never re-renders for it. Not a live region.
 */
export function BreadthPills() {
  const breadth = useBreadth();
  return (
    <div className="flex flex-wrap items-center gap-2" data-slot="breadth-pills">
      <Pill direction="up" value={breadth ? breadth.advancing : null} word="advancing" />
      <Pill direction="down" value={breadth ? breadth.declining : null} word="declining" />
    </div>
  );
}
