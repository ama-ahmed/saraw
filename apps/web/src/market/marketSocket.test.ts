import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeSocket, quote } from './fakeSocket.ts';
import { MarketSocket, type NetworkStatus, type PageVisibility } from './marketSocket.ts';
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

function setup(
  randomValue = 1,
  extra: Partial<ConstructorParameters<typeof MarketSocket>[0]> = {},
) {
  const net = fakeNetwork();
  const quotes: Quote[] = [];
  const warnings: Array<{ message: string; detail?: unknown }> = [];
  const stats = createDecodeStats();
  const socket = new MarketSocket({
    url: 'ws://test/ws?v=1',
    createSocket: (url) => new FakeSocket(url),
    onQuotes: (q) => quotes.push(...q),
    random: () => randomValue,
    network: net.network,
    stats,
    logger: { warn: (message, detail) => warnings.push({ message, detail }) },
    dev: true,
    rowsPerTick: 100, // the server's default: no config unless a test asks for one
    ...extra,
  });
  const states: string[] = [];
  socket.subscribeState(() => states.push(socket.getState()));
  return { socket, net, quotes, stats, states, warnings };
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

  it('a server close with code 1001 gives reconnecting and then a new socket', () => {
    const { socket } = setup(0);
    socket.start();
    FakeSocket.last.hello();
    const count = FakeSocket.instances.length;
    FakeSocket.last.serverClose(1001);
    expect(socket.getState()).toBe('reconnecting');
    vi.advanceTimersByTime(249);
    expect(FakeSocket.instances).toHaveLength(count);
    vi.advanceTimersByTime(1);
    expect(FakeSocket.instances).toHaveLength(count + 1);
    socket.dispose();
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
      {
        type: 'config',
        tickRate: 30,
        paused: false,
        rowsPerTick: 100,
        breadth: 0,
        rankBy: 'price',
        rankCount: 0,
        summary: 0,
      },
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
  it('sends config while live', async () => {
    const { socket } = setup();
    socket.start();
    FakeSocket.last.hello();
    expect(socket.setTickRate(30)).toBe(true);
    await flush();
    expect(FakeSocket.last.sent).toEqual([
      {
        type: 'config',
        tickRate: 30,
        paused: false,
        rowsPerTick: 100,
        breadth: 0,
        rankBy: 'price',
        rankCount: 0,
        summary: 0,
      },
    ]);
  });

  it('refuses values outside 1 to 60 without sending', () => {
    const { socket } = setup();
    socket.start();
    FakeSocket.last.hello();
    for (const bad of [0, 61, 2.5, Number.NaN]) expect(socket.setTickRate(bad)).toBe(false);
    expect(FakeSocket.last.sent).toEqual([]);
  });
});

const names = (count: number, prefix = 'S') =>
  Array.from({ length: count }, (_, i) => `${prefix}${i}`);

describe('client subscription limit', () => {
  it('sends the first 1,000 symbols in one subscribe and holds the rest back', async () => {
    const { socket, warnings } = setup();
    socket.start();
    FakeSocket.last.hello();
    const all = names(1001);
    for (const symbol of all) socket.retain(symbol);
    await flush();
    expect(FakeSocket.last.sent).toEqual([{ type: 'subscribe', symbols: all.slice(0, 1000) }]);
    expect(warnings).toHaveLength(1);
    expect(warnings[0]?.message).toContain('S1000');
  });

  it('logs nothing in production', async () => {
    const { socket, warnings } = setup(1, { dev: false });
    socket.start();
    FakeSocket.last.hello();
    for (const symbol of names(1001)) socket.retain(symbol);
    await flush();
    expect(warnings).toEqual([]);
  });
});

describe('waiting symbols take freed places', () => {
  async function full() {
    const ctx = setup();
    ctx.socket.start();
    FakeSocket.last.hello();
    const all = names(1000);
    for (const symbol of all) ctx.socket.retain(symbol);
    ctx.socket.retain('XOM');
    ctx.socket.retain('CVX');
    await flush();
    FakeSocket.last.sent.length = 0;
    return ctx;
  }

  it('sends unsubscribe before the subscribe that takes the place', async () => {
    const { socket } = await full();
    socket.release('S5');
    await flush();
    expect(FakeSocket.last.sent).toEqual([
      { type: 'unsubscribe', symbols: ['S5'] },
      { type: 'subscribe', symbols: ['XOM'] },
    ]);
  });

  it('gives the waiting consumer its snapshot quote', async () => {
    const { socket, quotes } = await full();
    socket.release('S5');
    await flush();
    FakeSocket.last.receive({ type: 'snapshot', quotes: [quote('XOM', 100, 1)] });
    expect(quotes.map((q) => q.symbol)).toEqual(['XOM']);
  });

  it('lets a released waiting symbol leave the queue silently', async () => {
    const { socket } = await full();
    socket.release('XOM');
    await flush();
    expect(FakeSocket.last.sent).toEqual([]);
    socket.release('S5');
    await flush();
    expect(FakeSocket.last.sent).toEqual([
      { type: 'unsubscribe', symbols: ['S5'] },
      { type: 'subscribe', symbols: ['CVX'] },
    ]);
  });

  it('reconnects at the limit with one subscribe', async () => {
    const { socket } = setup();
    socket.start();
    FakeSocket.last.hello();
    const all = names(1000);
    for (const symbol of all) socket.retain(symbol);
    for (const symbol of names(5, 'W')) socket.retain(symbol);
    await flush();
    FakeSocket.last.serverClose();
    socket.release('S1');
    socket.release('S2');
    await flush();
    vi.advanceTimersByTime(500);
    FakeSocket.last.hello();
    const sent = FakeSocket.last.sent;
    expect(sent).toHaveLength(1);
    expect(sent[0]?.symbols).toEqual([...all.filter((s) => s !== 'S1' && s !== 'S2'), 'W0', 'W1']);
  });
});

describe('symbol format', () => {
  it('refuses a lower-case symbol with a warning and sends nothing', async () => {
    const { socket, warnings } = setup();
    socket.start();
    FakeSocket.last.hello();
    socket.retain('aapl');
    socket.release('aapl');
    await flush();
    expect(FakeSocket.last.sent).toEqual([]);
    expect(warnings[0]?.message).toContain('aapl');
  });

  it('does not let one bad symbol block the batch', async () => {
    const { socket } = setup();
    socket.start();
    FakeSocket.last.hello();
    socket.retain('aapl');
    socket.retain('MSFT');
    await flush();
    expect(FakeSocket.last.sent).toEqual([{ type: 'subscribe', symbols: ['MSFT'] }]);
  });
});

describe('server errors', () => {
  it.each([
    ['unknown_symbol', ['NOPE']],
    ['rate_limited', undefined],
  ])('logs %s and stays live', (code, symbols) => {
    const { socket, warnings } = setup();
    socket.start();
    FakeSocket.last.hello();
    FakeSocket.last.receive({ type: 'error', code, message: 'x', ...(symbols ? { symbols } : {}) });
    expect(warnings).toHaveLength(1);
    expect(warnings[0]?.message).toContain(code);
    expect(JSON.stringify(warnings[0]?.detail)).toContain(symbols ? 'NOPE' : 'x');
    expect(socket.getState()).toBe('live');
    expect(FakeSocket.last.closeCalls).toBe(0);
  });
});

describe('a socket that cannot be created', () => {
  it('does not throw, retries with the normal backoff and recovers', () => {
    let failures = 2;
    const { socket, warnings } = setup(0, {
      createSocket: (url) => {
        if (failures-- > 0) throw new Error('bad url');
        return new FakeSocket(url);
      },
    });
    expect(() => socket.start()).not.toThrow();
    expect(socket.getState()).toBe('reconnecting');
    expect(warnings).toHaveLength(1);
    vi.advanceTimersByTime(250); // 0.5 s base, equal jitter, random 0: 250 ms
    expect(socket.getState()).toBe('reconnecting');
    vi.advanceTimersByTime(500); // second delay: 500 ms
    expect(FakeSocket.instances).toHaveLength(1);
    FakeSocket.last.hello();
    expect(socket.getState()).toBe('live');
  });

  it('goes offline instead when the browser is offline', () => {
    const { socket, net } = setup(1, {
      createSocket: () => {
        throw new Error('bad url');
      },
    });
    socket.start();
    net.set(false);
    expect(socket.getState()).toBe('offline');
  });
});

describe('snapshot after a server restart', () => {
  it('replaces an older-looking quote, then applies quotes from the snapshot time on', async () => {
    const { QuoteStore } = await import('./quoteStore.ts');
    const frames: Array<() => void> = [];
    const store = new QuoteStore((cb) => {
      frames.push(cb);
      return () => {};
    });
    const frame = () => {
      for (const cb of frames.splice(0)) cb();
    };
    const { socket } = setup(1, { onQuotes: (q, source) => store.apply(q, source) });
    socket.start();
    FakeSocket.last.hello();
    FakeSocket.last.receive({ type: 'snapshot', quotes: [quote('AAPL', 10, 1000)] });
    frame();
    expect(store.get('AAPL')?.ts).toBe(1000);

    const before = FakeSocket.last;
    before.serverClose();
    // `random: () => 1` gives the first retry delay of 500 ms. Stop there, so the new
    // socket is well inside its 10 s connect timeout when the server's hello arrives.
    vi.advanceTimersByTime(500);
    expect(FakeSocket.last).not.toBe(before);
    FakeSocket.last.hello();
    FakeSocket.last.receive({ type: 'snapshot', quotes: [quote('AAPL', 7, 400)] });
    frame();
    expect(store.get('AAPL')).toMatchObject({ price: 7, ts: 400 });

    FakeSocket.last.receive({ type: 'quotes', seq: 1, quotes: [quote('AAPL', 8, 400)] });
    frame();
    expect(store.get('AAPL')?.price).toBe(8);
    FakeSocket.last.receive({ type: 'quotes', seq: 2, quotes: [quote('AAPL', 9, 500)] });
    frame();
    expect(store.get('AAPL')?.price).toBe(9);
    socket.dispose();
  });
});

describe('stream settings', () => {
  const sentConfigs = () => FakeSocket.last.sent.filter((m) => m.type === 'config');

  it('pauses while live: one config with the tick rate in effect', async () => {
    const { socket } = setup();
    socket.start();
    FakeSocket.last.hello({ tickRate: 10 });
    expect(socket.setPaused(true)).toBe(true);
    await flush();
    expect(sentConfigs()).toEqual([
      {
        type: 'config',
        tickRate: 10,
        paused: true,
        rowsPerTick: 100,
        breadth: 0,
        rankBy: 'price',
        rankCount: 0,
        summary: 0,
      },
    ]);
  });

  it('sends several changes made in the same task as one config', async () => {
    const { socket } = setup();
    socket.start();
    FakeSocket.last.hello();
    socket.setBreadth(500);
    await flush();
    socket.setPaused(true);
    await flush();
    FakeSocket.last.sent.length = 0;
    socket.setBreadth(0);
    socket.setPaused(false);
    await flush();
    expect(sentConfigs()).toEqual([
      {
        type: 'config',
        tickRate: 10,
        paused: false,
        rowsPerTick: 100,
        breadth: 0,
        rankBy: 'price',
        rankCount: 0,
        summary: 0,
      },
    ]);
  });

  it('sets nothing on the wire while disconnected, then one config after hello', async () => {
    const { socket } = setup();
    socket.start();
    FakeSocket.last.hello();
    FakeSocket.last.serverClose();
    socket.setRowsPerTick(5);
    await flush();
    vi.advanceTimersByTime(500);
    expect(FakeSocket.last.sent).toEqual([]);
    FakeSocket.last.hello({ tickRate: 10 });
    expect(sentConfigs()).toEqual([
      {
        type: 'config',
        tickRate: 10,
        paused: false,
        rowsPerTick: 5,
        breadth: 0,
        rankBy: 'price',
        rankCount: 0,
        summary: 0,
      },
    ]);
  });

  it('refuses values out of range without sending anything', async () => {
    const { socket } = setup();
    socket.start();
    FakeSocket.last.hello();
    for (const bad of [0, 101, 2.5, Number.NaN]) expect(socket.setRowsPerTick(bad)).toBe(false);
    for (const bad of [-1, 20_001, 1.5, Number.NaN]) expect(socket.setBreadth(bad)).toBe(false);
    expect(socket.setPaused('yes' as unknown as boolean)).toBe(false);
    await flush();
    expect(FakeSocket.last.sent).toEqual([]);
  });

  it('carries the tick rate from hello when the app never set one', async () => {
    const { socket } = setup();
    socket.start();
    socket.setRowsPerTick(20);
    await flush();
    FakeSocket.last.hello({ tickRate: 30 });
    expect(sentConfigs()).toEqual([
      {
        type: 'config',
        tickRate: 30,
        paused: false,
        rowsPerTick: 20,
        breadth: 0,
        rankBy: 'price',
        rankCount: 0,
        summary: 0,
      },
    ]);
  });

  it('sends all settings first after a reconnect', async () => {
    const { socket } = setup();
    socket.start();
    FakeSocket.last.hello();
    socket.retain('AAPL');
    socket.setTickRate(60);
    socket.setPaused(true);
    socket.setRowsPerTick(50);
    socket.setBreadth(5000);
    await flush();
    FakeSocket.last.serverClose();
    vi.advanceTimersByTime(500);
    FakeSocket.last.hello();
    expect(FakeSocket.last.sent).toEqual([
      {
        type: 'config',
        tickRate: 60,
        paused: true,
        rowsPerTick: 50,
        breadth: 5000,
        rankBy: 'price',
        rankCount: 0,
        summary: 0,
      },
      { type: 'subscribe', symbols: ['AAPL'] },
    ]);
  });

  it('sends the app default of 20 rows per tick after hello', () => {
    FakeSocket.reset();
    const socket = new MarketSocket({
      url: 'ws://test/ws?v=1',
      createSocket: (url) => new FakeSocket(url),
      onQuotes: () => {},
      network: fakeNetwork().network,
      logger: { warn: () => {} },
      dev: false,
    });
    socket.start();
    FakeSocket.last.hello({ tickRate: 10 });
    expect(FakeSocket.last.sent).toEqual([
      {
        type: 'config',
        tickRate: 10,
        paused: false,
        rowsPerTick: 20,
        breadth: 0,
        rankBy: 'price',
        rankCount: 0,
        summary: 0,
      },
    ]);
    socket.dispose();
  });

  it('notifies readers of the settings only when one changes', () => {
    const { socket } = setup();
    let notified = 0;
    socket.subscribeSettings(() => notified++);
    socket.setPaused(false);
    socket.setRowsPerTick(100);
    expect(notified).toBe(0);
    socket.setPaused(true);
    socket.setRowsPerTick(5);
    expect(notified).toBe(2);
    expect([socket.getPaused(), socket.getRowsPerTick()]).toEqual([true, 5]);
  });
});

describe('latest breadth', () => {
  const breadth = (extra: Record<string, unknown> = {}) => ({
    type: 'breadth',
    count: 1000,
    advancing: 520,
    declining: 410,
    unchanged: 70,
    ts: 1_797_517_805_000,
    ...extra,
  });

  async function live() {
    const ctx = setup();
    ctx.socket.start();
    FakeSocket.last.hello();
    ctx.socket.setBreadth(1000);
    await flush();
    return ctx;
  }

  it('keeps the latest breadth and notifies its readers', async () => {
    const { socket } = await live();
    let notified = 0;
    socket.subscribeBreadth(() => notified++);
    FakeSocket.last.receive(breadth());
    expect(socket.getBreadth()).toMatchObject({ advancing: 520, declining: 410, unchanged: 70 });
    expect(notified).toBe(1);
  });

  it('drops an invalid breadth, counts it and keeps the one it had', async () => {
    const { socket, stats } = await live();
    FakeSocket.last.receive(breadth());
    FakeSocket.last.receive(breadth({ advancing: '520' }));
    expect(stats.invalid).toBe(1);
    expect(socket.getBreadth()?.advancing).toBe(520);
  });

  it('is kept across a disconnect', async () => {
    const { socket } = await live();
    FakeSocket.last.receive(breadth());
    FakeSocket.last.serverClose();
    expect(socket.getBreadth()?.count).toBe(1000);
  });

  it('is cleared at 0, and a late one is ignored without notifying anyone', async () => {
    const { socket } = await live();
    FakeSocket.last.receive(breadth());
    socket.setBreadth(0);
    expect(socket.getBreadth()).toBeNull();
    let notified = 0;
    socket.subscribeBreadth(() => notified++);
    FakeSocket.last.receive(breadth());
    expect(socket.getBreadth()).toBeNull();
    expect(notified).toBe(0);
  });

  it('ignores a breadth whose count is not the one last asked for', async () => {
    const { socket } = await live();
    FakeSocket.last.receive(breadth({ count: 151 }));
    expect(socket.getBreadth()).toBeNull();
    socket.setBreadth(151);
    FakeSocket.last.receive(breadth({ count: 151, advancing: 100, declining: 40, unchanged: 11 }));
    expect(socket.getBreadth()?.count).toBe(151);
  });
});

describe('rank settings', () => {
  const sentConfigs = () => FakeSocket.last.sent.filter((m) => m.type === 'config');

  it('starts with the server defaults: price, off', () => {
    const { socket } = setup();
    expect([socket.getRankBy(), socket.getRankCount()]).toEqual(['price', 0]);
  });

  it('turn ranking on while live: one config with the tick rate and both settings', async () => {
    const { socket } = setup();
    socket.start();
    FakeSocket.last.hello({ tickRate: 10 });
    expect(socket.setRankBy('change')).toBe(true);
    expect(socket.setRankCount(1000)).toBe(true);
    await flush();
    expect(sentConfigs()).toEqual([
      {
        type: 'config',
        tickRate: 10,
        paused: false,
        rowsPerTick: 100,
        breadth: 0,
        rankBy: 'change',
        rankCount: 1000,
        summary: 0,
      },
    ]);
  });

  it('refuses values out of range without sending anything', async () => {
    const { socket } = setup();
    socket.start();
    FakeSocket.last.hello();
    for (const bad of [-1, 20_001, 1.5, Number.NaN]) expect(socket.setRankCount(bad)).toBe(false);
    for (const bad of ['name', 'Price', 1, null]) {
      expect(socket.setRankBy(bad as unknown as 'price')).toBe(false);
    }
    await flush();
    expect(FakeSocket.last.sent).toEqual([]);
    expect([socket.getRankBy(), socket.getRankCount()]).toEqual(['price', 0]);
  });

  it('accepts the ends of the range', async () => {
    const { socket } = setup();
    expect(socket.setRankCount(20_000)).toBe(true);
    expect(socket.setRankCount(0)).toBe(true);
  });

  it('sends nothing when a setting is set to the value it has', async () => {
    const { socket } = setup();
    socket.start();
    FakeSocket.last.hello();
    socket.setRankBy('price');
    socket.setRankCount(0);
    await flush();
    expect(FakeSocket.last.sent).toEqual([]);
  });

  it('after a reconnect: a config with the rank settings once hello arrives', async () => {
    const { socket } = setup();
    socket.start();
    FakeSocket.last.hello();
    socket.setRankBy('price');
    socket.setRankCount(151);
    await flush();
    FakeSocket.last.serverClose();
    vi.advanceTimersByTime(500);
    expect(FakeSocket.last.sent).toEqual([]);
    FakeSocket.last.hello();
    expect(sentConfigs()).toEqual([
      {
        type: 'config',
        tickRate: 10,
        paused: false,
        rowsPerTick: 100,
        breadth: 0,
        rankBy: 'price',
        rankCount: 151,
        summary: 0,
      },
    ]);
  });

  it('a field other than price alone is sent after hello too', () => {
    const { socket } = setup();
    socket.setRankBy('changePercent');
    socket.start();
    FakeSocket.last.hello();
    expect(sentConfigs()).toEqual([expect.objectContaining({ rankBy: 'changePercent' })]);
  });

  it('notifies the settings readers when a rank setting changes', () => {
    const { socket } = setup();
    let notified = 0;
    socket.subscribeSettings(() => notified++);
    socket.setRankBy('change');
    socket.setRankCount(151);
    expect(notified).toBe(2);
  });
});

describe('latest rank', () => {
  const rank = (extra: Record<string, unknown> = {}) => ({
    type: 'rank',
    by: 'price',
    count: 3,
    symbols: ['F', 'T', 'AAPL'],
    ts: 1_797_517_805_000,
    ...extra,
  });

  async function live(by: 'price' | 'change' | 'changePercent' = 'price', count = 3) {
    const ctx = setup();
    ctx.socket.start();
    FakeSocket.last.hello();
    ctx.socket.setRankBy(by);
    ctx.socket.setRankCount(count);
    await flush();
    return ctx;
  }

  it('rank arrives: the latest rank reads its symbols in order and readers are notified', async () => {
    const { socket } = await live();
    let notified = 0;
    socket.subscribeRank(() => notified++);
    FakeSocket.last.receive(rank());
    expect(socket.getRank()?.symbols).toEqual(['F', 'T', 'AAPL']);
    expect(notified).toBe(1);
  });

  it('does not touch the quotes', async () => {
    const { socket, quotes } = await live();
    FakeSocket.last.receive(rank());
    expect(quotes).toEqual([]);
    expect(socket.getRank()?.by).toBe('price');
  });

  it('invalid rank: dropped, counted, the latest rank unchanged, nobody notified', async () => {
    const { socket, stats } = await live();
    FakeSocket.last.receive(rank());
    let notified = 0;
    socket.subscribeRank(() => notified++);
    FakeSocket.last.receive(rank({ symbols: ['F', 42, 'AAPL'] }));
    expect(stats.invalid).toBe(1);
    expect(socket.getRank()?.symbols).toEqual(['F', 'T', 'AAPL']);
    expect(notified).toBe(0);
  });

  it('late rank for another key: ignored, nobody notified', async () => {
    const { socket } = await live();
    socket.setRankBy('change');
    let notified = 0;
    socket.subscribeRank(() => notified++);
    FakeSocket.last.receive(rank());
    expect(socket.getRank()).toBeNull();
    expect(notified).toBe(0);
    FakeSocket.last.receive(rank({ by: 'change', symbols: ['AAPL', 'T', 'F'] }));
    expect(socket.getRank()?.symbols).toEqual(['AAPL', 'T', 'F']);
    expect(notified).toBe(1);
  });

  it('is cleared when the field changes, so an old order cannot come back', async () => {
    const { socket } = await live();
    FakeSocket.last.receive(rank());
    let notified = 0;
    socket.subscribeRank(() => notified++);
    socket.setRankBy('change');
    expect(socket.getRank()).toBeNull();
    expect(notified).toBe(1);
    socket.setRankBy('price');
    expect(socket.getRank()).toBeNull();
    expect(notified).toBe(1);
  });

  it('ignores a rank whose count is not the one last asked for', async () => {
    const { socket } = await live();
    socket.setRankCount(2);
    FakeSocket.last.receive(rank());
    expect(socket.getRank()).toBeNull();
    FakeSocket.last.receive(rank({ count: 2, symbols: ['T', 'F'] }));
    expect(socket.getRank()?.count).toBe(2);
  });

  it('is kept across a disconnect', async () => {
    const { socket } = await live();
    FakeSocket.last.receive(rank());
    FakeSocket.last.serverClose();
    vi.advanceTimersByTime(500);
    FakeSocket.last.hello();
    expect(socket.getRank()?.symbols).toEqual(['F', 'T', 'AAPL']);
  });

  it('is cleared at 0, and a late one is ignored without notifying anyone', async () => {
    const { socket } = await live();
    FakeSocket.last.receive(rank());
    let notified = 0;
    socket.subscribeRank(() => notified++);
    socket.setRankCount(0);
    expect(socket.getRank()).toBeNull();
    expect(notified).toBe(1);
    FakeSocket.last.receive(rank());
    expect(socket.getRank()).toBeNull();
    expect(notified).toBe(1);
  });
});

function fakeVisibility(startHidden = false) {
  let hidden = startHidden;
  let listener: ((hidden: boolean) => void) | null = null;
  const visibility: PageVisibility = {
    isHidden: () => hidden,
    subscribe(cb) {
      listener = cb;
      return () => {
        listener = null;
      };
    },
  };
  return {
    visibility,
    set(value: boolean) {
      hidden = value;
      listener?.(value);
    },
    listening: () => listener !== null,
  };
}

describe('hidden page', () => {
  const pausedSent = () =>
    FakeSocket.last.sent.filter((m) => m.type === 'config').map((m) => m.paused);

  it('pauses when the page is hidden and resumes when it is visible', async () => {
    const page = fakeVisibility();
    const { socket } = setup(1, { visibility: page.visibility });
    socket.start();
    FakeSocket.last.hello({ tickRate: 10 });
    page.set(true);
    await flush();
    expect(pausedSent()).toEqual([true]);
    expect(socket.getPaused()).toBe(false);
    page.set(false);
    await flush();
    expect(pausedSent()).toEqual([true, false]);
    expect(socket.getPaused()).toBe(false);
  });

  it("leaves the user's pause in place when the page comes back", async () => {
    const page = fakeVisibility();
    const { socket } = setup(1, { visibility: page.visibility });
    socket.start();
    FakeSocket.last.hello();
    socket.setPaused(true);
    await flush();
    page.set(true);
    await flush();
    page.set(false);
    await flush();
    expect(pausedSent()).toEqual([true]);
    expect(socket.getPaused()).toBe(true);
  });

  it("does not resume while hidden when the user's pause ends", async () => {
    const page = fakeVisibility();
    const { socket } = setup(1, { visibility: page.visibility });
    socket.start();
    FakeSocket.last.hello();
    socket.setPaused(true);
    await flush();
    page.set(true);
    socket.setPaused(false);
    await flush();
    expect(pausedSent()).toEqual([true]);
    expect(socket.getPaused()).toBe(false);
    page.set(false);
    await flush();
    expect(pausedSent()).toEqual([true, false]);
  });

  it('starts paused when the connection opens while hidden, and after a reconnect', async () => {
    const page = fakeVisibility(true);
    const { socket } = setup(1, { visibility: page.visibility });
    socket.start();
    FakeSocket.last.hello();
    expect(pausedSent()).toEqual([true]);
    FakeSocket.last.serverClose();
    vi.advanceTimersByTime(500);
    FakeSocket.last.hello();
    expect(pausedSent()).toEqual([true]);
    page.set(false);
    await flush();
    expect(pausedSent()).toEqual([true, false]);
  });

  it('sends nothing for a hidden page before hello, and stops listening on dispose', async () => {
    const page = fakeVisibility();
    const { socket } = setup(1, { visibility: page.visibility });
    socket.start();
    page.set(true);
    page.set(false);
    await flush();
    expect(FakeSocket.last.sent).toEqual([]);
    FakeSocket.last.hello();
    expect(pausedSent()).toEqual([]);
    expect(page.listening()).toBe(true);
    socket.dispose();
    expect(page.listening()).toBe(false);
  });
});

describe('hasConsumers', () => {
  it('is true while a consumer holds or waits for a symbol', () => {
    const { socket } = setup();
    expect(socket.hasConsumers('AAPL')).toBe(false);
    socket.retain('AAPL');
    socket.retain('AAPL');
    expect(socket.hasConsumers('AAPL')).toBe(true);
    socket.release('AAPL');
    expect(socket.hasConsumers('AAPL')).toBe(true);
    socket.release('AAPL');
    expect(socket.hasConsumers('AAPL')).toBe(false);
  });
});
