import { Badge } from '@/components/ui/badge.tsx';
import { cn } from '@/lib/utils.ts';
import { useConnectionState } from '@/market/market.tsx';
import type { ConnectionState } from '@/market/marketSocket.ts';

const WORDS: Record<ConnectionState, string> = {
  connecting: 'Connecting',
  live: 'Live',
  reconnecting: 'Reconnecting',
  offline: 'Offline',
};

const DOTS: Record<ConnectionState, string> = {
  connecting: 'border-2 border-muted-foreground bg-transparent',
  live: 'bg-gain',
  reconnecting: 'bg-(--warn-dot)',
  offline: 'bg-muted-foreground',
};

/** The connection state as a dot and a word. The only live region on the screen. */
export function ConnectionChip() {
  const state = useConnectionState();
  return (
    <Badge
      variant="outline"
      role="status"
      className="h-7 gap-2 bg-card px-3 text-[13px] font-semibold"
    >
      <span aria-hidden="true" className={cn('size-2 shrink-0 rounded-full', DOTS[state])} />
      {WORDS[state]}
    </Badge>
  );
}
