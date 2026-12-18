import { type QueryClient, queryOptions } from '@tanstack/react-query';
import type { Stock } from '@/market/protocol/schemas.ts';
import { fetchSummary, StockNotFoundError } from '@/market/protocol/summary.ts';
import { STOCKS_KEY } from '@/stocks/stocksQuery.ts';

/** The summary's `Cache-Control: max-age` (docs/api/rest.md). */
export const SUMMARY_STALE_MS = 60_000;

/**
 * One stock's details and range figures. Request/response data only (the live price is not in
 * it); not persisted: the persister writes `['stocks']` alone.
 */
export function summaryQuery(symbol: string, enabled = true) {
  return queryOptions({
    queryKey: ['stock', symbol] as const,
    queryFn: ({ signal }) => fetchSummary(symbol, signal),
    staleTime: SUMMARY_STALE_MS,
    networkMode: 'online',
    retry: (failures, error) => !(error instanceof StockNotFoundError) && failures < 1,
    refetchOnWindowFocus: false,
    enabled,
  });
}

/**
 * The stock as a stock list already in the cache holds it (any size), without fetching one:
 * facts to show at once while the summary loads, or when it cannot.
 */
export function cachedStock(client: QueryClient, symbol: string): Stock | undefined {
  for (const [, data] of client.getQueriesData<readonly Stock[]>({ queryKey: STOCKS_KEY })) {
    const stock = data?.find((item) => item.symbol === symbol);
    if (stock) return stock;
  }
  return undefined;
}
