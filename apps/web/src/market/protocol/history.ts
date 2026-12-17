import { z } from 'zod';
import { apiUrl } from '../address.ts';
import { SYMBOL_PATTERN } from './schemas.ts';

// The web app's own schemas for GET /api/stocks/{symbol}/history (docs/api/rest.md).
// Tolerant reader: unknown fields are dropped, an invalid point is dropped and counted.

export const RANGES = ['1D', '1W', '1M', '1Y'] as const;
export const Range = z.enum(RANGES);
export type Range = z.infer<typeof Range>;
export const DEFAULT_RANGE: Range = '1D';

export const HistoryPoint = z.object({
  ts: z.number().int(),
  price: z.number().positive().finite(),
});
export type HistoryPoint = z.infer<typeof HistoryPoint>;

/** The envelope only: points are checked one by one so a bad point does not lose the chart. */
export const HistoryEnvelope = z.object({
  symbol: z.string().regex(SYMBOL_PATTERN),
  range: Range,
  intervalMs: z.number().int().positive(),
  points: z.array(z.unknown()),
});

export interface History {
  symbol: string;
  range: Range;
  intervalMs: number;
  /** Sorted by `ts`, one point per `ts`. */
  points: HistoryPoint[];
}

export interface HistoryStats {
  /** Points dropped because they were invalid or repeated a `ts`. */
  invalidPoints: number;
}

export const historyStats: HistoryStats = { invalidPoints: 0 };

export function historyPath(symbol: string, range: Range): string {
  return `/api/stocks/${encodeURIComponent(symbol)}/history?range=${range}`;
}

/** The server does not know the symbol (404). */
export class HistoryNotFoundError extends Error {
  constructor(readonly symbol: string) {
    super(`No stock called ${symbol}`);
    this.name = 'HistoryNotFoundError';
  }
}

/** Any other failure: network, status, or a body that is not a history. */
export class HistoryLoadError extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message);
    this.name = 'HistoryLoadError';
  }
}

export function parseHistory(json: unknown, stats: HistoryStats = historyStats): History {
  const envelope = HistoryEnvelope.safeParse(json);
  if (!envelope.success) throw new HistoryLoadError('The response is not a price history');
  const byTs = new Map<number, HistoryPoint>();
  for (const item of envelope.data.points) {
    const parsed = HistoryPoint.safeParse(item);
    if (!parsed.success || byTs.has(parsed.data.ts)) {
      stats.invalidPoints++;
      continue;
    }
    byTs.set(parsed.data.ts, parsed.data);
  }
  const points = [...byTs.values()].sort((a, b) => a.ts - b.ts);
  const { symbol, range, intervalMs } = envelope.data;
  return { symbol, range, intervalMs, points };
}

/** GET the history. Throws `HistoryNotFoundError` on 404 and `HistoryLoadError` otherwise. */
export async function fetchHistory(
  symbol: string,
  range: Range,
  signal?: AbortSignal,
  fetchFn: typeof fetch = (input, init) => fetch(input, init),
): Promise<History> {
  const path = historyPath(symbol, range);
  let response: Response;
  try {
    response = await fetchFn(apiUrl(path), { signal });
  } catch (error) {
    if (signal?.aborted) throw error;
    throw new HistoryLoadError('The server did not answer');
  }
  if (response.status === 404) throw new HistoryNotFoundError(symbol);
  if (!response.ok) {
    throw new HistoryLoadError(`GET ${path} answered ${response.status}`, response.status);
  }
  let json: unknown;
  try {
    json = await response.json();
  } catch {
    throw new HistoryLoadError('The response is not JSON');
  }
  const history = parseHistory(json);
  if (history.symbol !== symbol || history.range !== range) {
    throw new HistoryLoadError(`GET ${path} answered for ${history.symbol} ${history.range}`);
  }
  return history;
}
