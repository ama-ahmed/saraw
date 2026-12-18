import { useEffect, useState } from 'react';
import { formatCount, MISSING } from '@/lib/format.ts';
import { useActivityCounters } from '@/market/market.tsx';

const SAMPLE_MS = 1000;
/** A row shows three live cells: price, change and change %. */
export const CELLS_PER_ROW = 3;

interface Stats {
  fps: number;
  /** 95th percentile of the intervals between frames in the last second, in ms. */
  p95: number | null;
  cells: number;
  messages: number;
}

/** Nearest-rank 95th percentile; null when there is nothing to measure. */
export function percentile95(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const rank = Math.min(sorted.length, Math.max(1, Math.ceil(sorted.length * 0.95)));
  return sorted[rank - 1] ?? null;
}

const oneDecimal = new Intl.NumberFormat('en-US', {
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
});

/**
 * fps, p95 frame time, cells/s and messages/s over the last second, refreshed once a second.
 * It owns its animation-frame loop and re-renders only itself, never the list. Not a live
 * region: a value that changes every second would flood a screen reader.
 */
export function StatsReadout() {
  const counters = useActivityCounters();
  const [stats, setStats] = useState<Stats | null>(null);

  useEffect(() => {
    let frames = 0;
    let previous: number | null = null;
    let intervals: number[] = [];
    let lastMessages = counters.messages();
    let lastUpdates = counters.updates();
    let raf = requestAnimationFrame(function loop(time) {
      frames++;
      if (previous !== null) intervals.push(time - previous);
      previous = time;
      raf = requestAnimationFrame(loop);
    });
    const timer = setInterval(() => {
      const messages = counters.messages();
      const updates = counters.updates();
      setStats({
        fps: frames,
        p95: percentile95(intervals),
        cells: (updates - lastUpdates) * CELLS_PER_ROW,
        messages: messages - lastMessages,
      });
      frames = 0;
      intervals = [];
      lastMessages = messages;
      lastUpdates = updates;
    }, SAMPLE_MS);
    return () => {
      cancelAnimationFrame(raf);
      clearInterval(timer);
    };
  }, [counters]);

  return (
    <dl className="m-0 grid grid-cols-4 gap-x-4 text-[13px] sm:flex sm:gap-x-5">
      <Stat label="fps" value={stats ? formatCount(stats.fps) : MISSING} />
      <Stat
        label="p95"
        value={stats && stats.p95 !== null ? `${oneDecimal.format(stats.p95)} ms` : MISSING}
      />
      <Stat label="cells/s" value={stats ? formatCount(stats.cells) : MISSING} />
      <Stat label="msg/s" value={stats ? formatCount(stats.messages) : MISSING} />
    </dl>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex min-w-0 flex-col gap-0.5 sm:flex-row sm:items-baseline sm:gap-1.5">
      <dt className="leading-[18px] text-muted-foreground">{label}</dt>
      <dd className="m-0 leading-5 font-semibold whitespace-nowrap tabular-nums">{value}</dd>
    </div>
  );
}
