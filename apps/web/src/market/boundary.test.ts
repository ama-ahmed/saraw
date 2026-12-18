import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeSocket, quote } from './fakeSocket.ts';
import { MarketSocket } from './marketSocket.ts';
import { createDecodeStats } from './protocol/decode.ts';
import { QuoteStore } from './quoteStore.ts';

// MarketSocket wired to a real QuoteStore, as main.tsx does.
function setup(random = 1) {
  const frames: Array<() => void> = [];
  const store = new QuoteStore((cb) => {
    frames.push(cb);
    return () => {};
  });
  const stats = createDecodeStats();
  const warnings: string[] = [];
  const attempts: number[] = [];
  let failures = 0;
  const socket = new MarketSocket({
    url: 'ws://test/ws?v=1',
    createSocket: (url) => {
      attempts.push(Date.now());
      if (failures > 0) {
        failures--;
        throw new Error('cannot create');
      }
      return new FakeSocket(url);
    },
    onQuotes: (q, source) => store.apply(q, source),
    random: () => random,
    network: { isOnline: () => true, subscribe: () => () => {} },
    rowsPerTick: 100,
    stats,
    logger: { warn: (m) => warnings.push(m) },
    dev: true,
  });
  const frame = () => {
    for (const cb of frames.splice(0)) cb();
  };
  return {
    socket,
    store,
    stats,
    warnings,
    attempts,
    frame,
    failNext: (n: number) => {
      failures = n;
    },
  };
}

beforeEach(() => {
  vi.useFakeTimers();
  FakeSocket.reset();
});
afterEach(() => {
  vi.useRealTimers();
});

describe('validation at the boundary, through MarketSocket and QuoteStore', () => {
  function stored() {
    const ctx = setup();
    ctx.socket.start();
    FakeSocket.last.hello();
    FakeSocket.last.receive({
      type: 'snapshot',
      quotes: [quote('MSFT', 410, 1), quote('AAPL', 200, 1)],
    });
    ctx.frame();
    return ctx;
  }

  it('one bad quote: AAPL applied, MSFT dropped and counted, stored MSFT unchanged', () => {
    const { store, stats, frame } = stored();
    const msftBefore = store.get('MSFT');
    expect(msftBefore).toEqual(quote('MSFT', 410, 1));
    FakeSocket.last.receive({
      type: 'quotes',
      seq: 1,
      quotes: [
        quote('AAPL', 231.5, 2),
        { symbol: 'MSFT', price: '412.10', change: 1, changePercent: 0.2, ts: 2 },
      ],
    });
    frame();
    expect(store.get('AAPL')).toEqual(quote('AAPL', 231.5, 2));
    expect(store.get('MSFT')).toBe(msftBefore);
    expect(store.get('MSFT')?.price).toBe(410);
    expect(stats.invalidQuotes).toBe(1);
  });

  it('not JSON: dropped, counted, no quote changes, state stays live', () => {
    const { store, stats, frame, socket } = stored();
    FakeSocket.last.receive('not json');
    frame();
    expect(stats.invalid).toBe(1);
    expect(store.get('AAPL')).toEqual(quote('AAPL', 200, 1));
    expect(store.get('MSFT')).toEqual(quote('MSFT', 410, 1));
    expect(socket.getState()).toBe('live');
  });

  it('unknown type: dropped without an error, counted as unknown type', () => {
    const { stats, socket } = stored();
    expect(() => FakeSocket.last.receive('{"type":"news","headline":"..."}')).not.toThrow();
    expect(stats.unknownType).toBe(1);
    expect(stats.invalid).toBe(0);
    expect(socket.getState()).toBe('live');
  });

  it('unknown field: a heartbeat with an extra field is accepted as a heartbeat', () => {
    const { stats, socket } = stored();
    FakeSocket.last.receive('{"type":"heartbeat","ts":1,"region":"eu"}');
    expect(stats.invalid).toBe(0);
    expect(stats.unknownType).toBe(0);
    // it counts as a sign of life: 12 s after it the connection is still alive
    vi.advanceTimersByTime(12_000);
    expect(socket.getState()).toBe('live');
  });

  it('an invalid message never reaches the store', () => {
    const { store, frame } = stored();
    FakeSocket.last.receive({ type: 'quotes', seq: 'x', quotes: [quote('AAPL', 1, 9)] });
    frame();
    expect(store.get('AAPL')?.price).toBe(200);
  });
});

describe('a socket that cannot be created: schedule within the range', () => {
  it('schedules the next attempt in the 0.5 s range and again after a later success', () => {
    for (const [random, low, high] of [
      [0, 250, 250],
      [1, 500, 500],
    ] as const) {
      FakeSocket.reset();
      const ctx = setup(random);
      ctx.failNext(2);
      expect(() => ctx.socket.start()).not.toThrow();
      expect(ctx.socket.getState()).toBe('reconnecting');
      expect(ctx.attempts).toHaveLength(1);
      vi.advanceTimersByTime(low - 1);
      expect(ctx.attempts).toHaveLength(1);
      vi.advanceTimersByTime(high - low + 1);
      expect(ctx.attempts).toHaveLength(2); // second attempt, also throws
      // the second delay is the doubled one: 0.5 s .. 1 s
      vi.advanceTimersByTime(low * 2 - 1);
      expect(ctx.attempts).toHaveLength(2);
      vi.advanceTimersByTime(1);
      expect(ctx.attempts).toHaveLength(3);
      FakeSocket.last.hello();
      expect(ctx.socket.getState()).toBe('live');
      // the next lost connection is retried within the range for 0.5 s
      FakeSocket.last.serverClose();
      vi.advanceTimersByTime(low - 1);
      expect(ctx.attempts).toHaveLength(3);
      vi.advanceTimersByTime(high - low + 1);
      expect(ctx.attempts).toHaveLength(4);
      ctx.socket.dispose();
    }
  });
});

describe('limits seen from the store', () => {
  const flush = () => Promise.resolve();

  it('a symbol waiting while 1,000 are subscribed is not sent when it mounts in a later task, and is logged once in development', async () => {
    const ctx = setup();
    ctx.socket.start();
    FakeSocket.last.hello();
    const all = Array.from({ length: 1000 }, (_, i) => `S${i}`);
    for (const s of all) ctx.socket.retain(s);
    await flush();
    FakeSocket.last.sent.length = 0;
    ctx.socket.retain('XOM');
    await flush();
    expect(FakeSocket.last.sent).toEqual([]);
    expect(ctx.warnings).toHaveLength(1); // development: one warning naming XOM
    expect(ctx.warnings[0]).toContain('XOM');
  });

  it('a refused symbol is not counted and not queued', async () => {
    const ctx = setup();
    ctx.socket.start();
    FakeSocket.last.hello();
    const all = Array.from({ length: 1000 }, (_, i) => `S${i}`);
    for (const s of all) ctx.socket.retain(s);
    ctx.socket.retain('aapl');
    await flush();
    FakeSocket.last.sent.length = 0;
    ctx.socket.release('S3');
    await flush();
    expect(FakeSocket.last.sent).toEqual([{ type: 'unsubscribe', symbols: ['S3'] }]);
  });
});
