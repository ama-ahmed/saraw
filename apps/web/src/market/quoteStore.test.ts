import { afterEach, describe, expect, it, vi } from 'vitest';
import { quote } from './fakeSocket.ts';
import { QuoteStore } from './quoteStore.ts';

function setup() {
  const frames: Array<() => void> = [];
  const store = new QuoteStore((cb) => {
    frames.push(cb);
    return () => {};
  });
  const frame = () => {
    for (const cb of frames.splice(0)) cb();
  };
  return { store, frames, frame };
}

describe('QuoteStore', () => {
  it('notifies once per frame with the last of several quotes', () => {
    const { store, frames, frame } = setup();
    const listener = vi.fn();
    store.subscribe('AAPL', listener);
    store.apply([quote('AAPL', 1, 1)], 'quotes');
    store.apply([quote('AAPL', 2, 2)], 'quotes');
    store.apply([quote('AAPL', 3, 3)], 'quotes');
    expect(frames).toHaveLength(1);
    expect(listener).not.toHaveBeenCalled();
    frame();
    expect(listener).toHaveBeenCalledTimes(1);
    expect(store.get('AAPL')?.price).toBe(3);
  });

  it('does not notify other symbols', () => {
    const { store, frame } = setup();
    const aapl = vi.fn();
    const msft = vi.fn();
    store.subscribe('AAPL', aapl);
    store.subscribe('MSFT', msft);
    store.apply([quote('MSFT', 10, 1)], 'quotes');
    frame();
    expect(msft).toHaveBeenCalledTimes(1);
    expect(aapl).not.toHaveBeenCalled();
  });

  it('ignores an older quote', () => {
    const { store, frame } = setup();
    store.apply([quote('AAPL', 5, 100)], 'quotes');
    frame();
    const listener = vi.fn();
    store.subscribe('AAPL', listener);
    store.apply([quote('AAPL', 4, 99)], 'quotes');
    frame();
    expect(store.get('AAPL')?.price).toBe(5);
    expect(listener).not.toHaveBeenCalled();
  });

  it('does not notify for an identical quote', () => {
    const { store, frame } = setup();
    store.apply([quote('AAPL', 5, 100)], 'quotes');
    frame();
    const listener = vi.fn();
    store.subscribe('AAPL', listener);
    store.apply([quote('AAPL', 5, 100)], 'quotes');
    frame();
    expect(listener).not.toHaveBeenCalled();
  });

  it('stops notifying after unsubscribe', () => {
    const { store, frame } = setup();
    const listener = vi.fn();
    store.subscribe('AAPL', listener)();
    store.apply([quote('AAPL', 5, 100)], 'quotes');
    frame();
    expect(listener).not.toHaveBeenCalled();
  });

  it('applies a snapshot quote older than the stored one and notifies', () => {
    const { store, frame } = setup();
    const listener = vi.fn();
    store.subscribe('AAPL', listener);
    store.apply([quote('AAPL', 5, 100)], 'quotes');
    frame();
    store.apply([quote('AAPL', 4, 50)], 'snapshot');
    frame();
    expect(store.get('AAPL')?.price).toBe(4);
    expect(listener).toHaveBeenCalledTimes(2);
  });

  it('ignores a quotes-message quote older than the pending snapshot quote', () => {
    const { store, frame } = setup();
    store.apply([quote('AAPL', 5, 100)], 'quotes');
    frame();
    store.apply([quote('AAPL', 4, 50)], 'snapshot');
    store.apply([quote('AAPL', 3, 40)], 'quotes');
    frame();
    expect(store.get('AAPL')?.price).toBe(4);
  });

  it('ignores a quotes-message quote older than a value pending for the next frame', () => {
    const { store, frame } = setup();
    store.apply([quote('AAPL', 5, 100)], 'quotes');
    store.apply([quote('AAPL', 4, 99)], 'quotes');
    frame();
    expect(store.get('AAPL')?.price).toBe(5);
  });
});

describe('Day fields and sparkline in the quote store', () => {
  const spark = Array.from({ length: 32 }, (_, i) => 100 + i);
  const full = (price: number, ts: number) => ({
    ...quote('AAPL', price, ts),
    low: 99,
    high: 140,
    volume: 1000,
  });

  it('a snapshot quote is held with its spark', () => {
    const { store, frame } = setup();
    store.apply([{ ...full(131, 1), spark }], 'snapshot');
    frame();
    expect(store.get('AAPL')).toMatchObject({ low: 99, high: 140, volume: 1000, spark });
  });

  it('a later quote keeps the spark and brings the new price', () => {
    const { store, frame } = setup();
    store.apply([{ ...full(131, 1), spark }], 'snapshot');
    frame();
    store.apply([{ ...full(132, 2), volume: 1500 }], 'quotes');
    frame();
    expect(store.get('AAPL')?.spark).toBe(spark);
    expect(store.get('AAPL')).toMatchObject({ price: 132, volume: 1500 });
  });

  it('keeps the spark when two quotes arrive in the same frame', () => {
    const { store, frame } = setup();
    store.apply([{ ...full(131, 1), spark }], 'snapshot');
    store.apply([full(132, 2)], 'quotes');
    frame();
    expect(store.get('AAPL')?.spark).toBe(spark);
  });

  it('a quote with only the old fields is accepted, its day fields missing', () => {
    const { store, frame } = setup();
    store.apply([quote('MSFT', 10, 1)], 'quotes');
    frame();
    const held = store.get('MSFT');
    expect(held?.price).toBe(10);
    expect(held?.spark).toBeUndefined();
    expect(held?.low).toBeUndefined();
    expect(held?.volume).toBeUndefined();
  });

  it('notifies when only the volume changes', () => {
    const { store, frame } = setup();
    store.apply([full(131, 1)], 'quotes');
    frame();
    const listener = vi.fn();
    store.subscribe('AAPL', listener);
    store.apply([{ ...full(131, 1), volume: 2000 }], 'quotes');
    frame();
    expect(listener).toHaveBeenCalledTimes(1);
  });
});

describe('QuoteStore forgets quotes nobody watches', () => {
  function forgetting(subscribed = new Set<string>()) {
    vi.useFakeTimers();
    const frames: Array<() => void> = [];
    const store = new QuoteStore(
      (cb) => {
        frames.push(cb);
        return () => {};
      },
      { isSubscribed: (symbol) => subscribed.has(symbol), forgetAfterMs: 30_000 },
    );
    const frame = () => {
      for (const cb of frames.splice(0)) cb();
    };
    return { store, frame, subscribed };
  }
  afterEach(() => {
    vi.useRealTimers();
  });

  it('forgets a quote nobody reads or subscribes to after 30 seconds', () => {
    const { store, frame } = forgetting();
    const stop = store.subscribe('AAPL', () => {});
    store.apply([quote('AAPL', 1, 1)], 'snapshot');
    frame();
    stop();
    vi.advanceTimersByTime(29_999);
    expect(store.get('AAPL')?.price).toBe(1);
    vi.advanceTimersByTime(1);
    expect(store.get('AAPL')).toBeUndefined();
    expect(store.has('AAPL')).toBe(false);
  });

  it('keeps a quote while a consumer reads it, however long', () => {
    const { store, frame } = forgetting();
    store.subscribe('AAPL', () => {});
    store.apply([quote('AAPL', 1, 1)], 'snapshot');
    frame();
    vi.advanceTimersByTime(120_000);
    expect(store.get('AAPL')?.price).toBe(1);
  });

  it('keeps it for a consumer that comes back in time, while it stays', () => {
    const { store, frame } = forgetting();
    const stop = store.subscribe('AAPL', () => {});
    store.apply([quote('AAPL', 1, 1)], 'snapshot');
    frame();
    stop();
    vi.advanceTimersByTime(20_000);
    store.subscribe('AAPL', () => {});
    expect(store.get('AAPL')?.price).toBe(1);
    vi.advanceTimersByTime(30_000);
    expect(store.get('AAPL')?.price).toBe(1);
  });

  it('keeps a subscribed quote nobody reads, with its spark, and forgets it once released', () => {
    const { store, frame, subscribed } = forgetting(new Set(['AAPL']));
    store.apply([{ ...quote('AAPL', 1, 1), spark: [1, 2] }], 'snapshot');
    frame();
    vi.advanceTimersByTime(90_000);
    expect(store.get('AAPL')?.spark).toEqual([1, 2]);
    subscribed.delete('AAPL');
    vi.advanceTimersByTime(60_000);
    expect(store.get('AAPL')).toBeUndefined();
  });

  it('forgets a quote that arrived for a symbol nobody reads', () => {
    const { store, frame } = forgetting();
    store.apply([quote('MSFT', 5, 1)], 'quotes');
    frame();
    expect(store.get('MSFT')?.price).toBe(5);
    vi.advanceTimersByTime(30_000);
    expect(store.get('MSFT')).toBeUndefined();
  });

  it('a forgotten symbol takes the next snapshot as new', () => {
    const { store, frame } = forgetting();
    store.apply([quote('AAPL', 1, 100)], 'quotes');
    frame();
    vi.advanceTimersByTime(30_000);
    const listener = vi.fn();
    store.subscribe('AAPL', listener);
    expect(store.get('AAPL')).toBeUndefined();
    store.apply([{ ...quote('AAPL', 2, 50), spark: [1, 2] }], 'snapshot');
    frame();
    expect(listener).toHaveBeenCalledTimes(1);
    expect(store.get('AAPL')?.price).toBe(2);
    expect(store.get('AAPL')?.spark).toEqual([1, 2]);
  });

  it('runs no timer when nothing is idle, and dispose clears it', () => {
    const { store, frame } = forgetting();
    store.subscribe('AAPL', () => {});
    store.apply([quote('AAPL', 1, 1)], 'snapshot');
    frame();
    expect(vi.getTimerCount()).toBe(0);
    store.apply([quote('MSFT', 1, 1)], 'snapshot');
    frame();
    expect(vi.getTimerCount()).toBe(1);
    store.dispose();
    expect(vi.getTimerCount()).toBe(0);
  });
});
