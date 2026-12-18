import { memo, useEffect, useRef, useState } from 'react';
import { formatChange, formatPrice } from '@/lib/format.ts';
import { cn } from '@/lib/utils.ts';
import { flashOnce } from '@/list/flash.ts';
import { useMarketHandle } from '@/market/market.tsx';
import type { Quote } from '@/market/protocol/schemas.ts';

export const MAX_TICKS = 9;

export interface Tick {
  id: number;
  ts: number;
  price: number;
  /** Change from the update before; undefined for the first one seen. */
  delta: number | undefined;
}

const time = new Intl.DateTimeFormat('en-GB', {
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
});

/** The newest tick first, at most `MAX_TICKS`. */
export function addTick(ticks: readonly Tick[], tick: Tick): Tick[] {
  return [tick, ...ticks].slice(0, MAX_TICKS);
}

const TickRow = memo(function TickRow({ tick, fresh }: { tick: Tick; fresh: boolean }) {
  const { socket } = useMarketHandle();
  const ref = useRef<HTMLLIElement>(null);
  const up = (tick.delta ?? 0) > 0;
  const down = (tick.delta ?? 0) < 0;
  // A new row tints once when it arrives, under the price flash rules.
  // biome-ignore lint/correctness/useExhaustiveDependencies: on mount only
  useEffect(() => {
    if (fresh && (up || down)) flashOnce(ref.current, up, socket.getState() === 'live');
  }, []);
  return (
    <li
      ref={ref}
      className="-mx-2 grid grid-cols-[1fr_auto_64px] items-center gap-3 rounded-md px-2 py-1 text-[13px] leading-[18px] tabular-nums"
    >
      <span className="text-muted-foreground">{time.format(tick.ts)}</span>
      <span
        className={cn(
          'font-semibold',
          up && 'text-gain',
          down && 'text-loss',
          !up && !down && 'text-foreground',
        )}
      >
        <span aria-hidden="true">{up ? '▲ ' : down ? '▼ ' : ''}</span>
        <span className="sr-only">{up ? 'up, ' : down ? 'down, ' : ''}</span>
        {formatPrice(tick.price)}
      </span>
      <span
        className={cn(
          'text-right',
          up && 'text-gain',
          down && 'text-loss',
          !up && !down && 'text-muted-foreground',
        )}
      >
        {tick.delta === undefined ? '' : formatChange(tick.delta)}
      </span>
    </li>
  );
});

/**
 * The last price updates of one stock since the page opened, newest first. Its own state, fed
 * from the quote store (never React Query, never the page): about one render per update of a
 * short list. The page's price holds the subscription; this only listens.
 */
export function LiveTicks({ symbol }: { symbol: string }) {
  const { store } = useMarketHandle();
  const [ticks, setTicks] = useState<Tick[]>([]);
  useEffect(() => {
    // The quote already stored came before the page opened: the baseline, not a tick.
    let last: Quote | undefined = store.get(symbol);
    let id = 0;
    setTicks([]);
    const read = () => {
      const quote = store.get(symbol);
      if (!quote || (last && quote.ts === last.ts && quote.price === last.price)) return;
      const delta = last ? quote.price - last.price : undefined;
      last = quote;
      id += 1;
      const tick: Tick = { id, ts: quote.ts, price: quote.price, delta };
      setTicks((current) => addTick(current, tick));
    };
    return store.subscribe(symbol, read);
  }, [store, symbol]);
  return (
    <section
      aria-labelledby="ticks-heading"
      className="flex flex-col gap-2 rounded-2xl border border-border bg-card px-4 pt-3.5 pb-2.5"
    >
      <div className="flex items-baseline justify-between gap-3">
        <h2 id="ticks-heading" className="text-sm leading-5 font-bold">
          Live ticks
        </h2>
        <span className="text-xs leading-4 text-muted-foreground">Newest first</span>
      </div>
      {ticks.length === 0 ? (
        <p className="py-1.5 text-[13px] leading-[18px] text-muted-foreground">
          Waiting for the first update…
        </p>
      ) : (
        <ol aria-label="Price updates" className="m-0 flex list-none flex-col p-0">
          {ticks.map((tick, index) => (
            <TickRow key={tick.id} tick={tick} fresh={index === 0} />
          ))}
        </ol>
      )}
    </section>
  );
}
