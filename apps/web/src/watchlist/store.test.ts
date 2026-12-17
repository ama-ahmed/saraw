// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { memoryStorage } from '@/testing/memoryStorage.ts';
import { parseSaved, WATCHLIST_KEY, WatchlistStore } from './store.ts';

const stores: WatchlistStore[] = [];
function make(storage: Parameters<typeof memoryStorage>[0] = {}, fail = {}) {
  const fake = memoryStorage(storage, fail);
  const store = new WatchlistStore(fake);
  stores.push(store);
  return { store, fake };
}
afterEach(() => {
  for (const s of stores.splice(0)) s.dispose();
});

const saved = (symbols: unknown[]) => JSON.stringify({ symbols });

function fromOtherTab(value: string | null, key: string | null = WATCHLIST_KEY) {
  window.dispatchEvent(new StorageEvent('storage', { key, newValue: value }));
}

describe('The watchlist is saved in this browser', () => {
  it('starts empty and persists every change under the versioned key', () => {
    const { store, fake } = make();
    expect(store.getSymbols()).toEqual([]);
    expect(store.toggle('AAPL')).toBe('added');
    expect(fake.data.get(WATCHLIST_KEY)).toBe('{"symbols":["AAPL"]}');
    expect(store.toggle('MSFT')).toBe('added');
    expect(store.toggle('AAPL')).toBe('removed');
    expect(JSON.parse(fake.data.get(WATCHLIST_KEY) ?? '')).toEqual({ symbols: ['MSFT'] });
    expect(store.has('AAPL')).toBe(false);
    expect(store.has('MSFT')).toBe(true);
  });

  it('reads back what was saved', () => {
    const { store } = make({ [WATCHLIST_KEY]: saved(['AAPL', 'MSFT']) });
    expect(store.getSymbols()).toEqual(['AAPL', 'MSFT']);
    expect(store.getPersistence()).toBe('saved');
  });

  it('gives a new array on each change and keeps it stable between changes', () => {
    const { store } = make();
    const first = store.getSymbols();
    expect(store.getSymbols()).toBe(first);
    store.toggle('AAPL');
    expect(store.getSymbols()).not.toBe(first);
  });

  it('ignores text that is no symbol', () => {
    const { store, fake } = make();
    expect(store.toggle('aapl')).toBeNull();
    expect(fake.data.size).toBe(0);
  });

  it('notifies the symbol and the any-change listeners, not other symbols', () => {
    const { store } = make();
    const aapl = vi.fn();
    const msft = vi.fn();
    const any = vi.fn();
    store.subscribe('AAPL', aapl);
    store.subscribe('MSFT', msft);
    store.subscribeAny(any);
    store.toggle('AAPL');
    expect(aapl).toHaveBeenCalledTimes(1);
    expect(msft).not.toHaveBeenCalled();
    expect(any).toHaveBeenCalledTimes(1);
  });

  it('never reads or writes another version key', () => {
    const { store, fake } = make({ 'mini-trading-app:watchlist:v0': saved(['AAPL']) });
    expect(store.getSymbols()).toEqual([]);
    store.toggle('MSFT');
    expect(fake.data.get('mini-trading-app:watchlist:v0')).toBe(saved(['AAPL']));
  });

  it('keeps a symbol the list does not hold when another is toggled', () => {
    const { store, fake } = make({ [WATCHLIST_KEY]: saved(['AAPL', 'ZZZZ']) });
    store.toggle('MSFT');
    expect(JSON.parse(fake.data.get(WATCHLIST_KEY) ?? '').symbols).toEqual([
      'AAPL',
      'ZZZZ',
      'MSFT',
    ]);
  });
});

describe('Saved data is checked when it is read', () => {
  it.each([
    ['not JSON', '{not json'],
    ['an array', '["AAPL"]'],
    ['symbols as text', '{"symbols":"AAPL"}'],
    ['null', 'null'],
    ['empty text', ''],
  ])('%s gives an empty list', (_name, raw) => {
    expect(parseSaved(raw)).toEqual([]);
    expect(make({ [WATCHLIST_KEY]: raw }).store.getSymbols()).toEqual([]);
  });

  it('drops invalid entries and repeats, ignores unknown fields', () => {
    const raw = '{"symbols":["AAPL",42,"aapl","AAPL",null,"MSFT"],"note":"x"}';
    expect(parseSaved(raw)).toEqual(['AAPL', 'MSFT']);
  });

  it('no value gives an empty list', () => {
    expect(parseSaved(null)).toEqual([]);
  });
});

describe('Works without storage', () => {
  it('without a storage, it works from memory', () => {
    const store = new WatchlistStore(null);
    stores.push(store);
    expect(store.getPersistence()).toBe('memory');
    store.toggle('AAPL');
    expect(store.has('AAPL')).toBe(true);
    expect(store.getPersistence()).toBe('memory');
  });

  it('a read that throws gives memory and an empty list', () => {
    const { store } = make({}, { read: new Error('blocked') });
    expect(store.getPersistence()).toBe('memory');
    expect(store.getSymbols()).toEqual([]);
    store.toggle('AAPL');
    expect(store.has('AAPL')).toBe(true);
  });

  it('a write that throws gives memory, a later good write gives saved again', () => {
    const data = new Map<string, string>();
    let full = true;
    const storage = {
      getItem: (k: string) => data.get(k) ?? null,
      setItem: (k: string, v: string) => {
        if (full) throw new DOMException('full', 'QuotaExceededError');
        data.set(k, v);
      },
    };
    const store = new WatchlistStore(storage);
    stores.push(store);
    const listener = vi.fn();
    store.subscribePersistence(listener);
    store.toggle('AAPL');
    expect(store.getPersistence()).toBe('memory');
    expect(store.has('AAPL')).toBe(true);
    expect(listener).toHaveBeenCalledTimes(1);
    full = false;
    store.toggle('MSFT');
    expect(store.getPersistence()).toBe('saved');
    expect(JSON.parse(data.get(WATCHLIST_KEY) ?? '').symbols).toEqual(['AAPL', 'MSFT']);
  });

  it('storage working keeps saved', () => {
    const { store } = make();
    store.toggle('AAPL');
    expect(store.getPersistence()).toBe('saved');
  });
});

describe('Other tabs follow', () => {
  it('takes a value written by another tab and notifies only what changed', () => {
    const { store } = make({ [WATCHLIST_KEY]: saved(['MSFT']) });
    const aapl = vi.fn();
    const msft = vi.fn();
    const any = vi.fn();
    store.subscribe('AAPL', aapl);
    store.subscribe('MSFT', msft);
    store.subscribeAny(any);
    fromOtherTab(saved(['MSFT', 'AAPL']));
    expect(store.has('AAPL')).toBe(true);
    expect(aapl).toHaveBeenCalledTimes(1);
    expect(msft).not.toHaveBeenCalled();
    expect(any).toHaveBeenCalledTimes(1);
  });

  it('storage cleared (key null) gives an empty list', () => {
    const { store } = make({ [WATCHLIST_KEY]: saved(['AAPL']) });
    fromOtherTab(null, null);
    expect(store.getSymbols()).toEqual([]);
  });

  it('a removed key gives an empty list', () => {
    const { store } = make({ [WATCHLIST_KEY]: saved(['AAPL']) });
    fromOtherTab(null);
    expect(store.has('AAPL')).toBe(false);
  });

  it('a damaged value gives an empty list without throwing', () => {
    const { store } = make({ [WATCHLIST_KEY]: saved(['AAPL']) });
    fromOtherTab('{not json');
    expect(store.getSymbols()).toEqual([]);
  });

  it('checks the new value like a read', () => {
    const { store } = make();
    fromOtherTab(saved(['AAPL', 7, 'bad symbol', 'AAPL']));
    expect(store.getSymbols()).toEqual(['AAPL']);
  });

  it('ignores other keys and does not notify without a change', () => {
    const { store } = make({ [WATCHLIST_KEY]: saved(['AAPL']) });
    const any = vi.fn();
    store.subscribeAny(any);
    fromOtherTab(saved([]), 'other');
    fromOtherTab(saved(['AAPL']));
    expect(store.has('AAPL')).toBe(true);
    expect(any).not.toHaveBeenCalled();
  });

  it('stops listening after dispose', () => {
    const { store } = make();
    store.dispose();
    fromOtherTab(saved(['AAPL']));
    expect(store.has('AAPL')).toBe(false);
  });
});
