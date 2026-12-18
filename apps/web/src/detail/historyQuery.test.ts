// @vitest-environment happy-dom
import { onlineManager, QueryClient, QueryObserver } from '@tanstack/react-query';
import {
  persistQueryClientRestore,
  persistQueryClientSave,
} from '@tanstack/react-query-persist-client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createPersistOptions, DEFAULT_STOCKS_KEY } from '@/stocks/stocksQuery.ts';
import { HISTORY_STALE_MS, historyQuery } from './historyQuery.ts';

const history = { symbol: 'AAPL', range: '1D', intervalMs: 300_000, points: [{ ts: 0, price: 1 }] };
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

afterEach(() => {
  onlineManager.setOnline(true);
  vi.unstubAllGlobals();
});

describe('history query', () => {
  it('has the documented settings per range', () => {
    expect(historyQuery('AAPL', '1D').queryKey).toEqual(['history', 'AAPL', '1D']);
    expect(Object.values(HISTORY_STALE_MS)).toEqual([60_000, 300_000, 900_000, 3_600_000]);
    for (const range of ['1D', '1W', '1M', '1Y'] as const) {
      const q = historyQuery('AAPL', range);
      expect(q.staleTime).toBe(HISTORY_STALE_MS[range]);
      expect(q.networkMode).toBe('online');
      expect(q.refetchOnWindowFocus).toBe(false);
    }
  });

  it('is never persisted', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => json(history)),
    );
    const data = new Map<string, string>();
    const storage = {
      getItem: (k: string) => data.get(k) ?? null,
      setItem: (k: string, v: string) => void data.set(k, v),
      removeItem: (k: string) => void data.delete(k),
    } as unknown as Storage;
    const client = new QueryClient();
    client.setQueryData(DEFAULT_STOCKS_KEY, [
      { symbol: 'AAPL', name: 'Apple Inc.', sector: 'Technology' },
    ]);
    await client.fetchQuery(historyQuery('AAPL', '1D'));
    expect(client.getQueryData(['history', 'AAPL', '1D'])).toBeDefined();
    const options = createPersistOptions(storage, 'x');
    await persistQueryClientSave({ queryClient: client, ...options });
    expect([...data.values()].join('')).not.toContain('history');
    const restored = new QueryClient();
    await persistQueryClientRestore({ queryClient: restored, ...options });
    expect(restored.getQueryData(['history', 'AAPL', '1D'])).toBeUndefined();
    expect(restored.getQueryData(DEFAULT_STOCKS_KEY)).toBeDefined();
  });

  it('does not retry a 404, and retries other failures once', async () => {
    const f404 = vi.fn(async () => json({ code: 'not_found', message: 'x' }, 404));
    vi.stubGlobal('fetch', f404);
    const client = new QueryClient();
    const options = { ...historyQuery('NOPE', '1D'), retryDelay: 0 };
    await expect(client.fetchQuery(options)).rejects.toBeDefined();
    expect(f404).toHaveBeenCalledTimes(1);

    const f500 = vi.fn(async () => json({ code: 'internal_error', message: 'x' }, 500));
    vi.stubGlobal('fetch', f500);
    await expect(
      client.fetchQuery({ ...historyQuery('AAPL', '1D'), retryDelay: 0 }),
    ).rejects.toBeDefined();
    expect(f500).toHaveBeenCalledTimes(2);
  });

  it('waits while the browser is offline and runs when it is back', async () => {
    const fetchFn = vi.fn(async () => json(history));
    vi.stubGlobal('fetch', fetchFn);
    onlineManager.setOnline(false);
    const client = new QueryClient();
    client.mount();
    const observer = new QueryObserver(client, historyQuery('AAPL', '1D'));
    const unsubscribe = observer.subscribe(() => {});
    await new Promise((r) => setTimeout(r, 20));
    expect(fetchFn).not.toHaveBeenCalled();
    expect(observer.getCurrentResult().fetchStatus).toBe('paused');
    onlineManager.setOnline(true);
    await vi.waitFor(() => expect(observer.getCurrentResult().data?.points.length).toBe(1));
    expect(fetchFn).toHaveBeenCalledTimes(1);
    unsubscribe();
    client.unmount();
  });
});
