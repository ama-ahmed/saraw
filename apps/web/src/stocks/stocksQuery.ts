import { createAsyncStoragePersister } from '@tanstack/query-async-storage-persister';
import { QueryClient, queryOptions } from '@tanstack/react-query';
import type { PersistQueryClientProviderProps } from '@tanstack/react-query-persist-client';
import { fetchStocks } from '@/market/protocol/rest.ts';

const HOUR = 60 * 60 * 1000;

export const STOCKS_KEY = ['stocks'] as const;
export const CACHE_KEY = 'mini-trading-app:stocks';
export const CACHE_MAX_AGE = 24 * HOUR;

/** Request/response data only: live prices never go through React Query. */
export const stocksQuery = queryOptions({
  queryKey: STOCKS_KEY,
  queryFn: ({ signal }) => fetchStocks(signal),
  staleTime: HOUR,
  gcTime: CACHE_MAX_AGE,
  refetchOnWindowFocus: false,
  retry: 1,
  // The list must also fail (not wait) while the browser says it is offline.
  networkMode: 'always',
});

export function createQueryClient(): QueryClient {
  return new QueryClient({ defaultOptions: { queries: { refetchOnWindowFocus: false } } });
}

type PersistOptions = PersistQueryClientProviderProps['persistOptions'];

/** Only the successful `['stocks']` query is written, so nothing else is ever stored. */
export function createPersistOptions(
  storage: Storage | undefined | null,
  buster: string,
): PersistOptions {
  return {
    persister: createAsyncStoragePersister({ storage, key: CACHE_KEY }),
    maxAge: CACHE_MAX_AGE,
    buster,
    dehydrateOptions: {
      shouldDehydrateQuery: (query) =>
        query.queryKey[0] === STOCKS_KEY[0] && query.state.status === 'success',
    },
  };
}

/** After the cache is restored the list is fetched once more, in the background. */
export function refetchAfterRestore(queryClient: QueryClient): Promise<void> {
  return queryClient.invalidateQueries({ queryKey: STOCKS_KEY });
}
