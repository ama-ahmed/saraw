import type { StorageLike } from '@/watchlist/store.ts';

/** A Map-backed storage for tests. Pass `fail` to make reads or writes throw. */
export function memoryStorage(
  initial: Record<string, string> = {},
  fail: { read?: Error; write?: Error } = {},
): StorageLike & { data: Map<string, string> } {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: (key) => {
      if (fail.read) throw fail.read;
      return data.get(key) ?? null;
    },
    setItem: (key, value) => {
      if (fail.write) throw fail.write;
      data.set(key, value);
    },
  };
}
