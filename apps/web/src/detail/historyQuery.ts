import { queryOptions } from '@tanstack/react-query';
import { fetchHistory, HistoryNotFoundError, type Range } from '@/market/protocol/history.ts';

/** How long a history stays fresh: the range's `Cache-Control: max-age` (docs/api/rest.md). */
export const HISTORY_STALE_MS: Record<Range, number> = {
  '1D': 60_000,
  '1W': 5 * 60_000,
  '1M': 15 * 60_000,
  '1Y': 60 * 60_000,
};

export const HISTORY_KEY = 'history';

/**
 * Request/response data only. Not persisted: the persister writes `['stocks']` alone.
 * Network mode `online` makes the query wait while the browser is offline.
 */
export function historyQuery(symbol: string, range: Range, enabled = true) {
  return queryOptions({
    queryKey: [HISTORY_KEY, symbol, range] as const,
    queryFn: ({ signal }) => fetchHistory(symbol, range, signal),
    staleTime: HISTORY_STALE_MS[range],
    networkMode: 'online',
    retry: (failures, error) => !(error instanceof HistoryNotFoundError) && failures < 1,
    refetchOnWindowFocus: false,
    enabled,
  });
}
