import { createAsyncStoragePersister } from '@tanstack/query-async-storage-persister';
import { QueryClient, queryOptions } from '@tanstack/react-query';
import type { PersistQueryClientProviderProps } from '@tanstack/react-query-persist-client';
import { fetchStocks, parseStocks } from '@/market/protocol/rest.ts';
import { DEFAULT_STOCK_COUNT } from './stockCount.ts';

const HOUR = 60 * 60 * 1000;

export const STOCKS_KEY = ['stocks'] as const;
export const DEFAULT_STOCKS_KEY = [...STOCKS_KEY, DEFAULT_STOCK_COUNT] as const;
/** Only this size is written to local storage (a 20,000-stock list is 1.5 MB of JSON). */
const PERSISTED_COUNT = DEFAULT_STOCK_COUNT;
export const CACHE_KEY = 'mini-trading-app:stocks';
export const CACHE_MAX_AGE = 24 * HOUR;

/**
 * Request/response data only: live prices never go through React Query. One query per list
 * size; the default size is fresh for an hour, the others are shown from memory and fetched
 * again in the background.
 */
export const stocksQuery = (count: number = DEFAULT_STOCK_COUNT) =>
  queryOptions({
    queryKey: [...STOCKS_KEY, count] as const,
    queryFn: ({ signal }) => fetchStocks(count, signal),
    staleTime: count === PERSISTED_COUNT ? HOUR : 0,
    gcTime: CACHE_MAX_AGE,
    refetchOnWindowFocus: false,
    retry: 1,
    // The list must also fail (not wait) while the browser says it is offline.
    networkMode: 'always',
  });

export function createQueryClient(): QueryClient {
  return new QueryClient({ defaultOptions: { queries: { refetchOnWindowFocus: false } } });
}

type PersistedClient = NonNullable<Awaited<ReturnType<Persister['restoreClient']>>>;
type Persister = ReturnType<typeof createAsyncStoragePersister>;

/**
 * Runs the stocks list of a restored cache through the REST schema: invalid entries are
 * dropped and counted; a list that is not usable removes the query, as if nothing were cached.
 */
export function sanitizeRestored(client: PersistedClient): PersistedClient {
  const queries = client.clientState?.queries;
  if (!Array.isArray(queries)) return { ...client, clientState: { mutations: [], queries: [] } };
  const kept: typeof queries = [];
  for (const query of queries) {
    if (query?.queryKey?.[0] !== STOCKS_KEY[0] || query.queryKey[1] !== PERSISTED_COUNT) continue;
    try {
      const data = (query.state as { data?: unknown }).data;
      const stocks = parseStocks({ stocks: data });
      if (stocks.length === 0) continue;
      kept.push({ ...query, state: { ...query.state, data: stocks } });
    } catch {
      // not a usable list: ignored
    }
  }
  return { ...client, clientState: { ...client.clientState, queries: kept } };
}

function checked(persister: Persister): Persister {
  return {
    ...persister,
    restoreClient: async () => {
      const client = await persister.restoreClient();
      if (!client) return client;
      try {
        return sanitizeRestored(client);
      } catch {
        return undefined;
      }
    },
  };
}

type PersistOptions = PersistQueryClientProviderProps['persistOptions'];

/** Only the successful default-size list is written, so nothing else is ever stored. */
export function createPersistOptions(
  storage: Storage | undefined | null,
  buster: string,
): PersistOptions {
  return {
    persister: checked(createAsyncStoragePersister({ storage, key: CACHE_KEY })),
    maxAge: CACHE_MAX_AGE,
    buster,
    dehydrateOptions: {
      shouldDehydrateQuery: (query) =>
        query.queryKey[0] === STOCKS_KEY[0] &&
        query.queryKey[1] === PERSISTED_COUNT &&
        query.state.status === 'success',
    },
  };
}

/** After the cache is restored the list is fetched once more, in the background. */
export function refetchAfterRestore(queryClient: QueryClient): Promise<void> {
  return queryClient.invalidateQueries({ queryKey: STOCKS_KEY });
}
