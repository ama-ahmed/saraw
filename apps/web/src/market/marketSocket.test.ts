import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeSocket, quote } from './fakeSocket.ts';
import { MarketSocket, type NetworkStatus } from './marketSocket.ts';
import { createDecodeStats } from './protocol/decode.ts';
import type { Quote } from './protocol/schemas.ts';

function fakeNetwork() {
  let online = true;
  let listener: ((online: boolean) => void) | null = null;
  const network: NetworkStatus = {
    isOnline: () => online,
    subscribe(cb) {
      listener = cb;
      return () => {
        listener = null;
      };
    },
  };
  return {
    network,
    set(value: boolean) {
      online = value;
      listener?.(value);
    },
  };
}

function setup(randomValue = 1) {
  const net = fakeNetwork();
  const quotes: Quote[] = [];
  const stats = createDecodeStats();
  const socket = new MarketSocket({
    url: 'ws://test/ws?v=1',
    createSocket: (url) => new FakeSocket(url),
    onQuotes: (q) => quotes.push(...q),
    random: () => randomValue,
    network: net.network,
    stats,
  });
  const states: string[] = [];
  socket.subscribeState(() => states.push(socket.getState()));
  return { socket, net, quotes, stats, states };
}

const flush = () => Promise.resolve();

beforeEach(() => {
  vi.useFakeTimers();
  FakeSocket.reset();
});
afterEach(() => {
  vi.useRealTimers();
});

describe('connection state', () => {
  it('is connecting until hello, then live', () => {
    const { socket } = setup();
    expect(socket.getState()).toBe('connecting');
    socket.start();
    FakeSocket.last.open();
    expect(socket.getState()).toBe('connecting');
    FakeSocket.last.receive({ type: 'hello', version: 1, tickRate: 10, heartbeatMs: 5000 });
    expect(socket.getState()).toBe('live');
    expect(FakeSocket.instances).toHaveLength(1);
    expect(FakeSocket.last.url).toBe('ws://test/ws?v=1');
  });

  it('start is idempotent: one socket however often it is called', () => {
    const { socket } = setup();
    socket.start();
    socket.start();
    expect(FakeSocket.instances).toHaveLength(1);
  });

  it('forwards snapshot and quotes and counts a seq gap', () => {
    const { socket, quotes, stats } = setup();
    socket.start();
    FakeSocket.last.hello();
    FakeSocket.last.receive({ type: 'snapshot', quotes: [quote('AAPL', 1, 1)] });
    FakeSocket.last.receive({ type: 'quotes', seq: 1, quotes: [quote('AAPL', 2, 2)] });
    FakeSocket.last.receive({ type: 'quotes', seq: 3, quotes: [quote('AAPL', 3, 3)] });
    expect(quotes.map((q) => q.price)).toEqual([1, 2, 3]);
    expect(stats.seqGaps).toBe(1);
  });
});

describe('reconnect with backoff and jitter', () => {
  it('waits within each documented range and never more than 15 s', () => {
    const lows = [250, 500, 1000, 2000, 4000, 7500];
    const highs = [500, 1000, 2000, 4000, 8000, 15000];
    for (const [random, bounds] of [
      [0, lows],
      [1, highs],
    ] as const) {
      FakeSocket.reset();
      const { socket } = setup(random);
      socket.start();
      for (const bound of bounds) {
        FakeSocket.last.serverClose();
        expect(socket.getState()).toBe('reconnecting');
        const count = FakeSocket.instances.length;
        vi.advanceTimersByTime(bound - 1);
        expect(FakeSocket.instances).toHaveLength(count);
        vi.advanceTimersByTime(1);
        expect(FakeSocket.instances).toHaveLength(count + 1);
      }
      FakeSocket.last.serverClose();
      vi.advanceTimersByTime(15000);
      expect(FakeSocket.instances).toHaveLength(bounds.length + 2);
      socket.dispose();
    }
  });

  it('resets the delay after reaching live', () => {
    const { socket } = setup(1);
    socket.start();
    for (const wait of [500, 1000, 2000]) {
      FakeSocket.last.serverClose();
      vi.advanceTimersByTime(wait);
    }
    FakeSocket.last.hello();
    FakeSocket.last.serverClose();
    const count = FakeSocket.instances.length;
    vi.advanceTimersByTime(500);
    expect(FakeSocket.instances).toHaveLength(count + 1);
  });

  it('treats a connection that sends no hello within 10 s as failed', () => {
    const { socket } = setup(1);
    socket.start();
    FakeSocket.last.open();
    vi.advanceTimersByTime(10_000);
    expect(socket.getState()).toBe('reconnecting');
    expect(FakeSocket.instances[0]?.closeCalls).toBe(1);
  });
});

describe('dead connection detection', () => {
  it('reconnects after 12.5 s of silence', () => {
    const { socket } = setup();
    socket.start();
    FakeSocket.last.hello();
    vi.advanceTimersByTime(12_499);
    expect(socket.getState()).toBe('live');
    vi.advanceTimersByTime(1);
    expect(socket.getState()).toBe('reconnecting');
    expect(FakeSocket.instances[0]?.closeCalls).toBe(1);
  });

  it('stays connected while heartbeats keep coming', () => {
    const { socket } = setup();
    socket.start();
    FakeSocket.last.hello();
    for (let i = 0; i < 12; i++) {
      vi.advanceTimersByTime(5000);
      FakeSocket.last.receive({ type: 'heartbeat', ts: Date.now() });
    }
    expect(socket.getState()).toBe('live');
    expect(FakeSocket.instances).toHaveLength(1);
    expect(FakeSocket.last.closeCalls).toBe(0);
  });
});

describe('reference-counted subscriptions', () => {
  it('subscribes on the first consumer and unsubscribes on the last', async () => {
    const { socket } = setup();
    socket.start();
    FakeSocket.last.hello();
    socket.retain('AAPL');
    socket.retain('AAPL');
    await flush();
    expect(FakeSocket.last.sent).toEqual([{ type: 'subscribe', symbols: ['AAPL'] }]);
    socket.release('AAPL');
    await flush();
    expect(FakeSocket.last.sent).toHaveLength(1);
    socket.release('AAPL');
    await flush();
    expect(FakeSocket.last.sent.at(-1)).toEqual({ type: 'unsubscribe', symbols: ['AAPL'] });
  });

  it('sends one subscribe for many consumers mounted in the same task', async () => {
    const { socket } = setup();
    socket.start();
    FakeSocket.last.hello();
    const symbols = Array.from({ length: 100 }, (_, i) => `S${i}`);
    for (const symbol of symbols) socket.retain(symbol);
    await flush();
    expect(FakeSocket.last.sent).toEqual([{ type: 'subscribe', symbols }]);
  });

  it('sends nothing for mount and unmount in the same task', async () => {
    const { socket } = setup();
    socket.start();
    FakeSocket.last.hello();
    socket.retain('AAPL');
    socket.release('AAPL');
    await flush();
    expect(FakeSocket.last.sent).toEqual([]);
  });

  it('splits into messages of at most 1,000 symbols', async () => {
    const { socket } = setup();
    socket.start();
    FakeSocket.last.hello();
    for (let i = 0; i < 2500; i++) socket.retain(`S${i}`);
    await flush();
    expect(FakeSocket.last.sent.map((m) => (m.symbols as string[]).length)).toEqual([
      1000, 1000, 500,
    ]);
  });
});

describe('resubscribe after reconnect', () => {
  it('sends config and exactly the symbols still wanted', async () => {
    const { socket } = setup();
    socket.start();
    FakeSocket.last.hello();
    socket.retain('AAPL');
    socket.retain('MSFT');
    socket.retain('TSLA');
    socket.setTickRate(30);
    await flush();
    FakeSocket.last.serverClose();
    socket.release('TSLA');
    await flush();
    vi.advanceTimersByTime(500);
    expect(FakeSocket.last.sent).toEqual([]); // nothing before hello
    FakeSocket.last.hello();
    expect(FakeSocket.last.sent).toEqual([
      { type: 'config', tickRate: 30 },
      { type: 'subscribe', symbols: ['AAPL', 'MSFT'] },
    ]);
  });

  it('does not send config when the tick rate is the default', () => {
    const { socket } = setup();
    socket.start();
    FakeSocket.last.hello();
    socket.setTickRate(10);
    FakeSocket.last.serverClose();
    vi.advanceTimersByTime(500);
    FakeSocket.last.hello();
    expect(FakeSocket.last.sent).toEqual([]);
  });
});

describe('offline', () => {
  it('goes offline without attempts, and reconnects at once when back online', () => {
    const { socket, net } = setup();
    socket.start();
    FakeSocket.last.hello();
    net.set(false);
    expect(socket.getState()).toBe('offline');
    vi.advanceTimersByTime(60_000);
    expect(FakeSocket.instances).toHaveLength(1);
    net.set(true);
    expect(FakeSocket.instances).toHaveLength(2);
    expect(socket.getState()).toBe('connecting');
  });

  it('starts offline when the browser is offline', () => {
    const { socket, net } = setup();
    net.set(false);
    socket.start();
    expect(socket.getState()).toBe('offline');
    expect(FakeSocket.instances).toHaveLength(0);
  });

  it('is offline for good after unsupported_version', () => {
    const { socket, net } = setup();
    socket.start();
    FakeSocket.last.open();
    FakeSocket.last.receive({ type: 'error', code: 'unsupported_version', message: 'no' });
    FakeSocket.last.serverClose(4000);
    expect(socket.getState()).toBe('offline');
    vi.advanceTimersByTime(60_000);
    net.set(false);
    net.set(true);
    expect(FakeSocket.instances).toHaveLength(1);
  });
});

describe('tick rate setting', () => {
  it('sends config while live', () => {
    const { socket } = setup();
    socket.start();
    FakeSocket.last.hello();
    expect(socket.setTickRate(30)).toBe(true);
    expect(FakeSocket.last.sent).toEqual([{ type: 'config', tickRate: 30 }]);
  });

  it('refuses values outside 1 to 60 without sending', () => {
    const { socket } = setup();
    socket.start();
    FakeSocket.last.hello();
    for (const bad of [0, 61, 2.5, Number.NaN]) expect(socket.setTickRate(bad)).toBe(false);
    expect(FakeSocket.last.sent).toEqual([]);
  });
});
