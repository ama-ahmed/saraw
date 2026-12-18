import { z } from 'zod';
import { apiUrl } from '../address.ts';
import { RANGES, type Range } from './history.ts';
import { Stock } from './schemas.ts';

// The web app's own schema for GET /api/stocks/{symbol} (docs/api/rest.md): one stock's
// details and, per range, the first, lowest and highest price of its history.
// Tolerant reader: unknown fields and ranges are dropped; a bad range is dropped alone.

export const RangeFigures = z.object({
  first: z.number().positive().finite(),
  low: z.number().positive().finite(),
  high: z.number().positive().finite(),
});
export type RangeFigures = z.infer<typeof RangeFigures>;

const SummaryEnvelope = Stock.extend({
  ranges: z.record(z.string(), z.unknown()),
});

export interface StockSummary {
  stock: Stock;
  /** The ranges the answer held in a usable form. */
  ranges: Partial<Record<Range, RangeFigures>>;
}

export function summaryPath(symbol: string): string {
  return `/api/stocks/${encodeURIComponent(symbol)}`;
}

/** The server does not know the symbol (404). */
export class StockNotFoundError extends Error {
  constructor(readonly symbol: string) {
    super(`No stock called ${symbol}`);
    this.name = 'StockNotFoundError';
  }
}

/** Any other failure: network, status, or a body that is not a stock summary. */
export class SummaryLoadError extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message);
    this.name = 'SummaryLoadError';
  }
}

export function parseSummary(json: unknown): StockSummary {
  const envelope = SummaryEnvelope.safeParse(json);
  if (!envelope.success) throw new SummaryLoadError('The response is not a stock summary');
  const { ranges: raw, ...fields } = envelope.data;
  const stock = Stock.parse(fields);
  const ranges: Partial<Record<Range, RangeFigures>> = {};
  for (const range of RANGES) {
    const parsed = RangeFigures.safeParse(raw[range]);
    if (parsed.success) ranges[range] = parsed.data;
  }
  return { stock, ranges };
}

/** GET the summary. Throws `StockNotFoundError` on 404 and `SummaryLoadError` otherwise. */
export async function fetchSummary(
  symbol: string,
  signal?: AbortSignal,
  fetchFn: typeof fetch = (input, init) => fetch(input, init),
): Promise<StockSummary> {
  const path = summaryPath(symbol);
  let response: Response;
  try {
    response = await fetchFn(apiUrl(path), { signal });
  } catch (error) {
    if (signal?.aborted) throw error;
    throw new SummaryLoadError('The server did not answer');
  }
  if (response.status === 404) throw new StockNotFoundError(symbol);
  if (!response.ok) {
    throw new SummaryLoadError(`GET ${path} answered ${response.status}`, response.status);
  }
  let json: unknown;
  try {
    json = await response.json();
  } catch {
    throw new SummaryLoadError('The response is not JSON');
  }
  const summary = parseSummary(json);
  if (summary.stock.symbol !== symbol) {
    throw new SummaryLoadError(`GET ${path} answered for ${summary.stock.symbol}`);
  }
  return summary;
}
