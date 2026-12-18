import { QueryObserver } from '@tanstack/react-query';
import {
  persistQueryClientRestore,
  persistQueryClientSave,
} from '@tanstack/react-query-persist-client';
import { describe, expect, it, vi } from 'vitest';
import { restStats } from '@/market/protocol/rest.ts';
import {
  CACHE_KEY,
  createPersistOptions,
  createQueryClient,
  DEFAULT_STOCKS_KEY,
  refetchAfterRestore,
  STOCKS_KEY,
  stocksQuery,
} from './stocksQuery.ts';

class MemoryStorage {
  data = new Map<string, string>();
  getItem = (key: string) => this.data.get(key) ?? null;
  setItem = (key: string, value: string) => {
    this.data.set(key, value);
  };
  removeItem = (key: string) => {
    this.data.delete(key);
  };
}

const stocks = [{ symbol: 'AAPL', name: 'Apple Inc.', sector: 'Technology' }];

async function save(storage: MemoryStorage, buster: string) {
  const client = createQueryClient();
  client.setQueryData(DEFAULT_STOCKS_KEY, stocks);
  client.setQueryData([...STOCKS_KEY, 1000], [...stocks, ...stocks]);
  client.setQueryData(['quote', 'AAPL'], { price: 1, change: 1, changePercent: 1 });
  client.setQueryData(['history', 'AAPL'], [1, 2]);
  const options = createPersistOptions(storage as unknown as Storage, buster);
  await persistQueryClientSave({ queryClient: client, ...options });
}

describe('stocks query', () => {
  it('has the documented cache settings', () => {
    const query = stocksQuery(151);
    expect(query.queryKey).toEqual(['stocks', 151]);
    expect(query.staleTime).toBe(3_600_000);
    expect(query.gcTime).toBe(86_400_000);
    expect(query.refetchOnWindowFocus).toBe(false);
    expect(query.retry).toBe(1);
    expect(query.networkMode).toBe('always');
  });

  it('keeps one query per list size, in memory until picked again and fetched again', () => {
    expect(stocksQuery().queryKey).toEqual(['stocks', 151]);
    expect(stocksQuery(20000).queryKey).toEqual(['stocks', 20000]);
    expect(stocksQuery(20000).staleTime).toBe(0);
    expect(stocksQuery(1000).queryKey).not.toEqual(stocksQuery(5000).queryKey);
  });

  it('persists only the default list, with no prices (a 20,000-stock list is 1.5 MB)', async () => {
    const storage = new MemoryStorage();
    await save(storage, '0.2.0');
    const text = storage.getItem(CACHE_KEY) as string;
    const persisted = JSON.parse(text) as {
      clientState: { queries: Array<{ queryKey: unknown[] }> };
    };
    expect(persisted.clientState.queries.map((q) => q.queryKey)).toEqual([['stocks', 151]]);
    for (const field of ['price', 'change', 'changePercent']) expect(text).not.toContain(field);
  });

  it('restores with the same version and discards another version', async () => {
    const storage = new MemoryStorage();
    await save(storage, '0.2.0');

    const same = createQueryClient();
    await persistQueryClientRestore({
      queryClient: same,
      ...createPersistOptions(storage as unknown as Storage, '0.2.0'),
    });
    expect(same.getQueryData(DEFAULT_STOCKS_KEY)).toEqual(stocks);

    const other = createQueryClient();
    await persistQueryClientRestore({
      queryClient: other,
      ...createPersistOptions(storage as unknown as Storage, '0.3.0'),
    });
    expect(other.getQueryData(DEFAULT_STOCKS_KEY)).toBeUndefined();
  });

  it('fetches a restored list once more', async () => {
    const client = createQueryClient();
    client.setQueryData(DEFAULT_STOCKS_KEY, stocks);
    const queryFn = vi.fn(async () => stocks);
    const observer = new QueryObserver(client, { ...stocksQuery(151), queryFn });
    const unsubscribe = observer.subscribe(() => {});
    expect(queryFn).not.toHaveBeenCalled(); // fresh: nothing to fetch yet
    await refetchAfterRestore(client);
    expect(queryFn).toHaveBeenCalledTimes(1);
    unsubscribe();
  });
});

describe('restored cache is checked', () => {
  async function restoreWith(data: unknown) {
    const storage = new MemoryStorage();
    await save(storage, '0.2.0');
    const raw = JSON.parse(storage.getItem(CACHE_KEY) as string);
    raw.clientState.queries[0].state.data = data;
    storage.setItem(CACHE_KEY, JSON.stringify(raw));
    const client = createQueryClient();
    await persistQueryClientRestore({
      queryClient: client,
      ...createPersistOptions(storage as unknown as Storage, '0.2.0'),
    });
    return client.getQueryData(DEFAULT_STOCKS_KEY);
  }

  it('Damaged cache entry: drops the null entry and keeps the rest', async () => {
    const list = Array.from({ length: 150 }, (_, i) => ({
      symbol: `S${i}`,
      name: 'N',
      sector: 'Technology',
    }));
    const before = restStats.invalidStocks;
    const data = (await restoreWith([...list, null])) as unknown[];
    expect(data).toHaveLength(150);
    expect(restStats.invalidStocks).toBe(before + 1);
  });

  it('Unreadable cache: a list that is not an array is ignored', async () => {
    expect(await restoreWith({ not: 'an array' })).toBeUndefined();
    expect(await restoreWith('text')).toBeUndefined();
  });

  it('Cache with no valid stock: an empty list or only invalid entries is not restored', async () => {
    expect(await restoreWith([])).toBeUndefined();
    expect(await restoreWith([null, null])).toBeUndefined();
  });
});
