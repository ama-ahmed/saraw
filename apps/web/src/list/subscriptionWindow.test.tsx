// @vitest-environment happy-dom
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeSocket } from '@/market/fakeSocket.ts';
import { createHarness, type Harness, makeStocks } from '@/testing/harness.tsx';
import { stubBoxSize } from '@/testing/layout.ts';
import { DEFAULT_SORT } from './order.ts';
import { StockList } from './StockList.tsx';
import { SubscriptionWindow, windowFor } from './subscriptionWindow.ts';

let h: Harness;
const stocks = makeStocks(151);
const symbols = stocks.map((s) => s.symbol);

const flushMicrotasks = () => act(async () => {});
const sent = () => FakeSocket.last.sent;
const subscribed = () => {
  const set = new Set<string>();
  for (const message of sent()) {
    for (const symbol of (message.symbols as string[] | undefined) ?? []) {
      if (message.type === 'subscribe') set.add(symbol);
      if (message.type === 'unsubscribe') set.delete(symbol);
    }
  }
  return set;
};
const range = (first: number, last: number) => ({ first, last });

/** A window on the real socket, with the connection already live. */
function setup() {
  act(() => FakeSocket.last.hello());
  return new SubscriptionWindow(h.market.socket);
}

beforeEach(() => {
  vi.useFakeTimers();
  h = createHarness();
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
  h.cleanup();
});

describe('windowFor', () => {
  it('is the visible rows plus as many rows above and below, clamped', () => {
    expect(windowFor(range(0, 11), 151)).toEqual({ start: 0, end: 23 });
    expect(windowFor(range(40, 51), 151)).toEqual({ start: 28, end: 63 }); // rows 29 to 64
    expect(windowFor(range(145, 150), 151)).toEqual({ start: 139, end: 150 });
  });
});

describe('Subscriptions follow the visible rows', () => {
  it('first view: one subscribe with the first 24 symbols in display order', async () => {
    const win = setup();
    win.update(symbols, range(0, 11));
    await flushMicrotasks();
    expect(sent()).toEqual([{ type: 'subscribe', symbols: symbols.slice(0, 24) }]);
  });

  it('a small scroll stays inside the range: nothing is sent', async () => {
    const win = setup();
    win.update(symbols, range(0, 11));
    await flushMicrotasks();
    sent().length = 0;
    win.update(symbols, range(3, 14));
    vi.advanceTimersByTime(500);
    await flushMicrotasks();
    expect(sent()).toEqual([]);
  });

  it('scrolling past the range: within 150 ms the window is rows 29 to 64, unsubscribe first', async () => {
    const win = setup();
    win.update(symbols, range(0, 11));
    await flushMicrotasks();
    vi.advanceTimersByTime(200);
    sent().length = 0;
    win.update(symbols, range(40, 51));
    await flushMicrotasks();
    expect(sent().map((m) => m.type)).toEqual(['unsubscribe', 'subscribe']);
    expect([...subscribed()].sort()).toEqual(symbols.slice(28, 64).sort());
  });

  it('fast scrolling sends at most one change per 150 ms and ends at the final position', async () => {
    const win = setup();
    win.update(symbols, range(0, 11));
    await flushMicrotasks();
    sent().length = 0;
    let rounds = 0;
    for (let ms = 0; ms < 1000; ms += 10) {
      win.update(
        symbols,
        range(Math.min((12 + ms * 1.2) | 0, 139), Math.min(23 + ((ms * 1.2) | 0), 150)),
      );
      vi.advanceTimersByTime(10);
      await flushMicrotasks();
      rounds++;
    }
    expect(rounds).toBe(100);
    // each change is an unsubscribe plus a subscribe; 1 s holds at most 7 throttle slots
    expect(sent().length).toBeLessThanOrEqual(2 * Math.ceil(1000 / 150) + 2);
    win.update(symbols, range(100, 111));
    vi.advanceTimersByTime(150);
    await flushMicrotasks();
    expect([...subscribed()].sort()).toEqual(symbols.slice(88, 124).sort());
  });

  it('search narrows the subscriptions to the match', async () => {
    const win = setup();
    win.update(symbols, range(0, 11));
    await flushMicrotasks();
    vi.advanceTimersByTime(200);
    win.update(['AAPL'], range(0, 0));
    await flushMicrotasks();
    expect([...subscribed()]).toEqual(['AAPL']);
  });

  it('releases everything on dispose', async () => {
    const win = setup();
    win.update(symbols, range(0, 11));
    await flushMicrotasks();
    win.dispose();
    await flushMicrotasks();
    expect(subscribed().size).toBe(0);
  });
});

describe('the list wires the window to the viewport', () => {
  it('subscribes to the first rows of a 12-row viewport and releases them on unmount', async () => {
    stubBoxSize(764); // under the 44 px header, 12 rows of 60 px
    act(() => FakeSocket.last.hello());
    await h.render(
      <StockList
        rows={stocks}
        symbols={symbols}
        sort={DEFAULT_SORT}
        onSort={() => {}}
        onSector={() => {}}
      />,
    );
    await flushMicrotasks();
    const first = sent().filter((m) => m.type === 'subscribe');
    expect(first).toHaveLength(1);
    const subscribedSymbols = (first[0]?.symbols ?? []) as string[];
    expect(subscribedSymbols).toEqual(symbols.slice(0, subscribedSymbols.length));
    expect(subscribedSymbols.length).toBeGreaterThanOrEqual(24);
    expect(subscribedSymbols.length).toBeLessThan(40);
    await h.render(null);
    await flushMicrotasks();
    expect(subscribed().size).toBe(0);
  });
});
