/** A point as the chart takes it: `time` in seconds. */
export interface ChartPoint {
  time: number;
  value: number;
}

/**
 * What a live quote does to the chart. A quote in the last point's interval moves the last point;
 * a quote in a later interval is a new point at that interval's start. The chart's `update`
 * does both, so the result is the point to hand to it. Null when there is nothing to move yet
 * and for a quote older than the last point (the history is newer than it, so it is ignored).
 */
export function livePoint(
  last: ChartPoint | undefined,
  intervalMs: number,
  quote: { ts: number; price: number },
): ChartPoint | null {
  if (!last || intervalMs <= 0 || !Number.isFinite(quote.price)) return null;
  const start = (Math.floor(quote.ts / intervalMs) * intervalMs) / 1000;
  if (start < last.time) return null;
  return { time: start, value: quote.price };
}

/** Runs `fn` at most once per `ms`, at the end of the wait, with nothing to keep in React. */
export function trailingThrottle(fn: () => void, ms: number) {
  let timer: ReturnType<typeof setTimeout> | null = null;
  return {
    call() {
      if (timer === null) {
        timer = setTimeout(() => {
          timer = null;
          fn();
        }, ms);
      }
    },
    cancel() {
      if (timer !== null) clearTimeout(timer);
      timer = null;
    },
  };
}
