import { type Stock, SYMBOL_PATTERN } from '@/market/protocol/schemas.ts';

export type StockView =
  { kind: 'known'; stock: Stock } | { kind: 'loading' } | { kind: 'failed' } | { kind: 'unknown' };

export interface StockSources {
  /** The stock from its summary (`GET /api/stocks/{symbol}`), once it answered. */
  summary: Stock | undefined;
  /** The summary or the history answered 404. */
  notFound: boolean;
  /** The summary failed for another reason (network, status, body). */
  summaryFailed: boolean;
  /** The stock in a stock list already cached in this browser, if any holds it. */
  cached: Stock | undefined;
}

/**
 * What the page knows about its stock. *Unknown* only when the server said so (a 404) or the
 * symbol could never be one: a cached list never decides it. The summary's facts win over a
 * cached list's; a cached list's keep the page up while the summary loads or fails.
 */
export function resolveStock(symbol: string, sources: StockSources): StockView {
  if (!SYMBOL_PATTERN.test(symbol) || sources.notFound) return { kind: 'unknown' };
  const stock = sources.summary ?? sources.cached;
  if (stock) return { kind: 'known', stock };
  return sources.summaryFailed ? { kind: 'failed' } : { kind: 'loading' };
}
