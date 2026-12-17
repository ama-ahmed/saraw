import { describe, expect, it, vi } from 'vitest';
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
