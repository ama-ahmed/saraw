import type { Range } from '@/market/protocol/history.ts';

export interface TimeFormats {
  /** An axis label for a time in seconds. */
  axis: (seconds: number) => string;
  /** The crosshair label: date and time, or the date alone on 1Y. */
  point: (seconds: number) => string;
}

const AXIS: Record<Range, Intl.DateTimeFormatOptions> = {
  '1D': { hour: 'numeric' },
  '1W': { month: 'short', day: 'numeric' },
  '1M': { month: 'short', day: 'numeric' },
  '1Y': { month: 'short', year: 'numeric' },
};

const POINT: Record<Range, Intl.DateTimeFormatOptions> = {
  '1D': { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' },
  '1W': { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' },
  '1M': { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' },
  '1Y': { month: 'short', day: 'numeric', year: 'numeric' },
};

const cache = new Map<string, TimeFormats>();

/** Formatters for a range, in the browser's time zone unless one is given (tests). */
export function timeFormats(range: Range, timeZone?: string): TimeFormats {
  const key = `${range}|${timeZone ?? ''}`;
  let formats = cache.get(key);
  if (!formats) {
    const axis = new Intl.DateTimeFormat('en-US', { ...AXIS[range], timeZone });
    const point = new Intl.DateTimeFormat('en-US', { ...POINT[range], timeZone });
    formats = {
      axis: (seconds) => axis.format(seconds * 1000),
      point: (seconds) => point.format(seconds * 1000),
    };
    cache.set(key, formats);
  }
  return formats;
}
