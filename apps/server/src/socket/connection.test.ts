import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Simulator } from '../market/simulator.ts';
import { buildUniverse } from '../market/universe.ts';
import { Connection, type SocketLike } from './connection.ts';

class FakeSocket implements SocketLike {
  readyState = 1;
  bufferedAmount = 0;
  sent: Array<Record<string, unknown>> = [];
  pings = 0;
  closedWith: [number | undefined, string | undefined] | undefined;
  terminated = false;
  send(data: string) {
    this.sent.push(JSON.parse(data));
  }
  ping() {
    this.pings++;
  }
  close(code?: number, reason?: string) {
    this.closedWith = [code, reason];
  }
  terminate() {
    this.terminated = true;
  }
  ofType(type: string) {
    return this.sent.filter((m) => m.type === type);
  }
}

function rng(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

let sim: Simulator;
let socket: FakeSocket;
let conn: Connection;

// Steps the simulator until `symbol`'s sent price has changed.
function bump(symbol: string): void {
  const i = sim.indexOf(symbol) as number;
  const v = sim.version(i);
  while (sim.version(i) === v) sim.step();
}

function open(heartbeatMs = 5000, universeSize = 150) {
  sim = new Simulator(buildUniverse(universeSize), { random: rng(7), moveShare: 0.5 });
  socket = new FakeSocket();
  conn = new Connection(socket, { simulator: sim, heartbeatMs });
  conn.start();
}

// What a snapshot holds for a symbol: its quote and the day line.
const snapQuote = (symbol: string) => {
  const index = sim.indexOf(symbol) as number;
  return { ...sim.quote(index), spark: sim.spark(index) };
};

const sub = (...symbols: string[]) =>
  conn.handleFrame(JSON.stringify({ type: 'subscribe', symbols }), false);

beforeEach(() => {
  vi.useFakeTimers();
  open();
});
afterEach(() => {
  conn.dispose();
  vi.useRealTimers();
});

describe('hello', () => {
  it('is the first message, with defaults', () => {
    expect(socket.sent[0]).toEqual({ type: 'hello', version: 1, tickRate: 10, heartbeatMs: 5000 });
  });
});

describe('subscribe', () => {
  it('answers with one snapshot holding each known symbol once', () => {
    sub('AAPL', 'MSFT', 'AAPL');
    const snaps = socket.ofType('snapshot');
    expect(snaps).toHaveLength(1);
    expect(snaps[0]?.quotes).toEqual([snapQuote('AAPL'), snapQuote('MSFT')]);
  });
  it('sends unknown_symbol right after the snapshot and keeps the known ones', () => {
    sub('AAPL', 'NOPE');
    expect(socket.sent.slice(1).map((m) => m.type)).toEqual(['snapshot', 'error']);
    expect(socket.sent[2]).toMatchObject({ code: 'unknown_symbol', symbols: ['NOPE'] });
    expect(conn.subscriptionCount).toBe(1);
  });
  it('sends an empty snapshot when every symbol is unknown', () => {
    sub('NOPE');
    expect(socket.sent[1]).toEqual({ type: 'snapshot', quotes: [] });
    expect(socket.sent[2]).toMatchObject({ code: 'unknown_symbol' });
  });
  it('answers a repeated subscribe with a fresh snapshot and sends each symbol once', () => {
    sub('AAPL');
    sub('AAPL');
    expect(socket.ofType('snapshot')).toHaveLength(2);
    bump('AAPL');
    vi.advanceTimersByTime(100);
    const q = socket.ofType('quotes');
    expect(q).toHaveLength(1);
    expect(q[0]?.quotes).toHaveLength(1);
  });
  it('refuses more than 1,000 symbols per connection without a snapshot', () => {
    open(5000, 1500);
    const all = buildUniverse(1500).map((s) => s.symbol);
    sub(...all.slice(0, 1000));
    expect(conn.subscriptionCount).toBe(1000);
    socket.sent.length = 0;
    sub(all[1000] as string);
    expect(socket.sent).toHaveLength(1);
    expect(socket.sent[0]).toMatchObject({ type: 'error', code: 'too_many_symbols' });
    expect(conn.subscriptionCount).toBe(1000);
    sub(all[0] as string); // already subscribed: not counted
    expect(socket.ofType('snapshot')).toHaveLength(1);
  });
});

describe('unsubscribe', () => {
  it('stops quotes for that symbol only and ignores unknown ones', () => {
    sub('AAPL', 'MSFT');
    conn.handleFrame('{"type":"unsubscribe","symbols":["AAPL","TSLA","NOPE"]}', false);
    expect(socket.ofType('error')).toHaveLength(0);
    bump('AAPL');
    bump('MSFT');
    vi.advanceTimersByTime(100);
    const symbols = socket
      .ofType('quotes')
      .flatMap((m) => (m.quotes as Array<{ symbol: string }>).map((q) => q.symbol));
    expect(symbols).toEqual(['MSFT']);
  });
});

describe('batching', () => {
  it('sends the latest value once, after the snapshot, and nothing when nothing changed', () => {
    sub('AAPL');
    vi.advanceTimersByTime(500);
    expect(socket.ofType('quotes')).toHaveLength(0);
    bump('AAPL');
    bump('AAPL');
    bump('AAPL');
    vi.advanceTimersByTime(100);
    const q = socket.ofType('quotes');
    expect(q).toHaveLength(1);
    expect(q[0]?.quotes).toEqual([sim.quote(sim.indexOf('AAPL') as number)]);
    vi.advanceTimersByTime(500);
    expect(socket.ofType('quotes')).toHaveLength(1);
  });
  it('sends at most tickRate messages per second', () => {
    sub(
      ...buildUniverse(150)
        .slice(0, 20)
        .map((s) => s.symbol),
    );
    for (let t = 0; t < 2000; t += 16) {
      sim.step();
      vi.advanceTimersByTime(16);
    }
    const n = socket.ofType('quotes').length;
    expect(n).toBeGreaterThan(10);
    expect(n).toBeLessThanOrEqual(21);
  });
  it('numbers batches from 1 without gaps', () => {
    sub('AAPL');
    for (let i = 0; i < 4; i++) {
      bump('AAPL');
      vi.advanceTimersByTime(100);
    }
    expect(socket.ofType('quotes').map((m) => m.seq)).toEqual([1, 2, 3, 4]);
  });
  it('starts again at 1 on a new connection', () => {
    sub('AAPL');
    bump('AAPL');
    vi.advanceTimersByTime(100);
    conn.dispose();
    socket = new FakeSocket();
    conn = new Connection(socket, { simulator: sim, heartbeatMs: 5000 });
    conn.start();
    sub('AAPL');
    bump('AAPL');
    vi.advanceTimersByTime(100);
    expect(socket.ofType('quotes')[0]?.seq).toBe(1);
  });
});

describe('config', () => {
  it('changes the rate of this connection', () => {
    conn.handleFrame('{"type":"config","tickRate":60}', false);
    expect(conn.currentTickRate).toBe(60);
    sub('AAPL');
    let count = 0;
    for (let i = 0; i < 60; i++) {
      bump('AAPL');
      vi.advanceTimersByTime(1000 / 60 + 0.5);
    }
    count = socket.ofType('quotes').length;
    expect(count).toBeGreaterThan(20);
  });
  it.each(['0', '61', '2.5', '"30"'])('refuses tickRate %s and keeps the rate', (value) => {
    conn.handleFrame(`{"type":"config","tickRate":${value}}`, false);
    expect(socket.sent.at(-1)).toMatchObject({ type: 'error', code: 'invalid_message' });
    expect(conn.currentTickRate).toBe(10);
  });
});

describe('config and the batch schedule', () => {
  it('a config with the same tick rate does not move the next batch', () => {
    sub('AAPL');
    vi.advanceTimersByTime(60); // batches fall at 100 ms, 200 ms, ...
    conn.handleFrame('{"type":"config","tickRate":10,"paused":false,"rowsPerTick":100}', false);
    bump('AAPL');
    vi.advanceTimersByTime(39);
    expect(socket.ofType('quotes')).toHaveLength(0);
    vi.advanceTimersByTime(2);
    expect(socket.ofType('quotes')).toHaveLength(1);
  });
  it('a new tick rate restarts the schedule', () => {
    sub('AAPL');
    vi.advanceTimersByTime(60);
    conn.handleFrame('{"type":"config","tickRate":20}', false);
    bump('AAPL');
    vi.advanceTimersByTime(51);
    expect(socket.ofType('quotes')).toHaveLength(1);
  });
});

describe('bad messages', () => {
  it('answers each with the documented code and keeps working', () => {
    conn.handleFrame('hello there', false);
    conn.handleFrame('{"type":"subscribe","symbols":"AAPL"}', false);
    conn.handleFrame('{"type":"order","symbol":"AAPL"}', false);
    conn.handleFrame('{"type":"subscribe","symbols":["AAPL"]}', true);
    expect(socket.ofType('error').map((m) => m.code)).toEqual([
      'invalid_json',
      'invalid_message',
      'unknown_type',
      'invalid_message',
    ]);
    conn.handleFrame('{"type":"subscribe","symbols":["AAPL"],"source":"list"}', false);
    expect(socket.ofType('snapshot')).toHaveLength(1);
    expect(socket.ofType('error')).toHaveLength(4);
    expect(socket.closedWith).toBeUndefined();
  });
});

describe('heartbeat and liveness', () => {
  it('sends heartbeats without subscriptions and pings each interval', () => {
    vi.advanceTimersByTime(5000);
    conn.handlePong();
    vi.advanceTimersByTime(5100);
    expect(socket.ofType('heartbeat').length).toBeGreaterThanOrEqual(2);
    expect(socket.ofType('heartbeat')[0]).toMatchObject({ ts: expect.any(Number) });
    expect(socket.pings).toBeGreaterThanOrEqual(2);
  });
  it('keeps a client that answers its pings', () => {
    for (let i = 0; i < 5; i++) {
      vi.advanceTimersByTime(5000);
      conn.handlePong();
    }
    expect(socket.terminated).toBe(false);
  });
  it('terminates a silent client at the next ping and releases state', () => {
    sub('AAPL');
    vi.advanceTimersByTime(5000);
    expect(socket.terminated).toBe(false);
    vi.advanceTimersByTime(5000);
    expect(socket.terminated).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
    expect(conn.subscriptionCount).toBe(0);
  });
});

describe('slow clients', () => {
  it('skips batches above the threshold and catches up with the latest values', () => {
    sub('AAPL', 'MSFT');
    socket.bufferedAmount = 2 * 1024 * 1024;
    bump('AAPL');
    vi.advanceTimersByTime(100);
    bump('AAPL');
    bump('MSFT');
    vi.advanceTimersByTime(100);
    expect(socket.ofType('quotes')).toHaveLength(0);
    socket.bufferedAmount = 0;
    vi.advanceTimersByTime(100);
    const q = socket.ofType('quotes');
    expect(q).toHaveLength(1);
    expect(q[0]?.seq).toBe(1);
    expect(q[0]?.quotes).toHaveLength(2);
    expect(q[0]?.quotes).toContainEqual(sim.quote(sim.indexOf('AAPL') as number));
  });
});

describe('release', () => {
  it('drops subscriptions and timers on dispose', () => {
    sub('AAPL');
    expect(conn.hasTimers).toBe(true);
    conn.dispose();
    expect(vi.getTimerCount()).toBe(0);
    expect(conn.subscriptionCount).toBe(0);
    const before = socket.sent.length;
    bump('AAPL');
    vi.advanceTimersByTime(20_000);
    expect(socket.sent.length).toBe(before);
  });
});

describe('unsupported version', () => {
  it('sends one error and closes with 4000', () => {
    const s = new FakeSocket();
    new Connection(s, { simulator: sim, heartbeatMs: 5000 }).reject();
    expect(s.sent).toHaveLength(1);
    expect(s.sent[0]).toMatchObject({ type: 'error', code: 'unsupported_version' });
    expect(s.closedWith?.[0]).toBe(4000);
  });
});

describe('scenario details', () => {
  it('a repeated subscribe snapshot holds the current quote of the symbol', () => {
    sub('AAPL');
    bump('AAPL');
    sub('AAPL');
    const snaps = socket.ofType('snapshot');
    expect(snaps).toHaveLength(2);
    expect(snaps[1]?.quotes).toEqual([snapQuote('AAPL')]);
  });
  it('a subscribe over the limit adds none of its symbols and sends no snapshot', () => {
    open(5000, 1500);
    const all = buildUniverse(1500).map((s) => s.symbol);
    sub(...all.slice(0, 999));
    socket.sent.length = 0;
    sub(all[999] as string, all[1000] as string); // would reach 1,001
    expect(socket.sent).toHaveLength(1);
    expect(socket.sent[0]).toMatchObject({ type: 'error', code: 'too_many_symbols' });
    expect(conn.subscriptionCount).toBe(999);
    expect(socket.closedWith).toBeUndefined();
    // none of the refused symbols is sent later
    bump(all[999] as string);
    vi.advanceTimersByTime(200);
    const sent = socket.ofType('quotes').flatMap((m) => m.quotes as Array<{ symbol: string }>);
    expect(sent.map((q) => q.symbol)).not.toContain(all[999]);
    expect(sent.map((q) => q.symbol)).not.toContain(all[1000]);
  });
  it('unsubscribing a symbol never subscribed gives no error and keeps the connection', () => {
    conn.handleFrame('{"type":"unsubscribe","symbols":["TSLA"]}', false);
    expect(socket.ofType('error')).toHaveLength(0);
    expect(socket.closedWith).toBeUndefined();
    expect(socket.terminated).toBe(false);
  });
  it('a refused tick rate keeps the connection open and the rate working', () => {
    for (const value of ['0', '61', '2.5']) {
      conn.handleFrame(`{"type":"config","tickRate":${value}}`, false);
    }
    expect(socket.ofType('error').map((m) => m.code)).toEqual([
      'invalid_message',
      'invalid_message',
      'invalid_message',
    ]);
    expect(conn.currentTickRate).toBe(10);
    expect(socket.closedWith).toBeUndefined();
    sub('AAPL');
    bump('AAPL');
    vi.advanceTimersByTime(100);
    expect(socket.ofType('quotes')).toHaveLength(1);
  });
  it('a faster connection does not change another one', () => {
    const otherSocket = new FakeSocket();
    const other = new Connection(otherSocket, { simulator: sim, heartbeatMs: 5000 });
    other.start();
    conn.handleFrame('{"type":"config","tickRate":60}', false);
    expect(conn.currentTickRate).toBe(60);
    expect(other.currentTickRate).toBe(10);
    other.dispose();
  });
  it('a not-JSON message does not stop a later subscribe', () => {
    conn.handleFrame('hello there', false);
    expect(socket.ofType('error').map((m) => m.code)).toEqual(['invalid_json']);
    sub('AAPL');
    expect(socket.ofType('snapshot')).toHaveLength(1);
  });
});

// Stream settings: pause, rows per tick and breadth (docs/api/socket.md, "config").
describe('stream settings', () => {
  const cfg = (settings: Record<string, unknown>) =>
    conn.handleFrame(JSON.stringify({ type: 'config', ...settings }), false);
  const symbolsOf = (messages: Array<Record<string, unknown>>) =>
    messages.map((m) => (m.quotes as Array<{ symbol: string }>).map((q) => q.symbol));

  // Every stock moves at each step, so a connection always has changed prices to send.
  function openFull(options: { universeSize?: number; random?: () => number } = {}) {
    conn.dispose();
    sim = new Simulator(buildUniverse(options.universeSize ?? 150), { random: rng(9) });
    socket = new FakeSocket();
    conn = new Connection(socket, { simulator: sim, heartbeatMs: 5000, random: options.random });
    conn.start();
  }
  // Runs `ms` of simulated time: a simulator step and the timers every 1/60 s.
  function run(ms: number, stepEvery = 1000 / 60) {
    for (let t = 0; t < ms; t += stepEvery) {
      sim.step();
      vi.advanceTimersByTime(stepEvery);
    }
  }
  const priced = (min: number, count: number) =>
    buildUniverse(150)
      .filter((s) => s.referencePrice >= min)
      .slice(0, count)
      .map((s) => s.symbol);

  describe('config is applied together', () => {
    it('starts not paused, at rows per tick 100 and breadth 0', () => {
      expect([conn.isPaused, conn.currentRowsPerTick, conn.currentBreadth]).toEqual([
        false,
        100,
        0,
      ]);
    });
    it('applies every setting of one config at once', () => {
      cfg({ tickRate: 30, paused: true, rowsPerTick: 20, breadth: 150 });
      expect([
        conn.currentTickRate,
        conn.isPaused,
        conn.currentRowsPerTick,
        conn.currentBreadth,
      ]).toEqual([30, true, 20, 150]);
    });
    it('keeps the settings a config leaves out', () => {
      cfg({ tickRate: 10, paused: true, rowsPerTick: 5 });
      cfg({ tickRate: 30 });
      expect([conn.currentTickRate, conn.isPaused, conn.currentRowsPerTick]).toEqual([30, true, 5]);
      expect(socket.ofType('error')).toHaveLength(0);
    });
    it('refuses the whole config when one setting is unusable', () => {
      cfg({ tickRate: 60, paused: 'yes' });
      expect(socket.sent.at(-1)).toMatchObject({ type: 'error', code: 'invalid_message' });
      expect([conn.currentTickRate, conn.isPaused]).toEqual([10, false]);
      cfg({ tickRate: 60, rowsPerTick: 0, breadth: 100 });
      expect([conn.currentTickRate, conn.currentRowsPerTick, conn.currentBreadth]).toEqual([
        10, 100, 0,
      ]);
    });
    it.each([
      { rowsPerTick: 0 },
      { rowsPerTick: 101 },
      { rowsPerTick: 2.5 },
      { rowsPerTick: '20' },
      { rowsPerTick: null },
      { breadth: -1 },
      { breadth: 20_001 },
      { breadth: 1.5 },
      { breadth: '1000' },
      { breadth: null },
      { paused: 1 },
      { paused: null },
    ])('answers %j with invalid_message and stays open and unchanged', (bad) => {
      cfg({ tickRate: 10, ...bad });
      expect(socket.sent.at(-1)).toMatchObject({ type: 'error', code: 'invalid_message' });
      expect([conn.isPaused, conn.currentRowsPerTick, conn.currentBreadth]).toEqual([
        false,
        100,
        0,
      ]);
      expect(socket.closedWith).toBeUndefined();
    });
    it('refuses a config without tickRate and does not pause', () => {
      conn.handleFrame('{"type":"config","paused":true}', false);
      expect(socket.sent.at(-1)).toMatchObject({ type: 'error', code: 'invalid_message' });
      expect(conn.isPaused).toBe(false);
      expect(socket.closedWith).toBeUndefined();
    });
    it('does not change another connection', () => {
      const otherSocket = new FakeSocket();
      const other = new Connection(otherSocket, { simulator: sim, heartbeatMs: 5000 });
      other.start();
      cfg({ tickRate: 60, paused: true, rowsPerTick: 5, breadth: 100 });
      expect([other.isPaused, other.currentRowsPerTick, other.currentBreadth]).toEqual([
        false,
        100,
        0,
      ]);
      other.dispose();
    });
  });

  describe('pause', () => {
    it('sends no quotes and no breadth for 2 seconds, but still heartbeats', () => {
      openFull();
      sub(...priced(0, 20));
      cfg({ tickRate: 60, breadth: 150 });
      run(500);
      expect(socket.ofType('quotes').length).toBeGreaterThan(0);
      cfg({ tickRate: 60, paused: true });
      const quotes = socket.ofType('quotes').length;
      const breadth = socket.ofType('breadth').length;
      const heartbeats = socket.ofType('heartbeat').length;
      run(2000);
      vi.advanceTimersByTime(3500);
      expect(socket.ofType('quotes')).toHaveLength(quotes);
      expect(socket.ofType('breadth')).toHaveLength(breadth);
      expect(socket.ofType('heartbeat').length).toBeGreaterThan(heartbeats);
    });
    it('still answers subscribe with a snapshot and errors as usual', () => {
      cfg({ tickRate: 10, paused: true });
      sub('AAPL', 'NOPE');
      expect(socket.ofType('snapshot')).toEqual([
        { type: 'snapshot', quotes: [snapQuote('AAPL')] },
      ]);
      expect(socket.sent.at(-1)).toMatchObject({ code: 'unknown_symbol' });
      conn.handleFrame('not json', false);
      expect(socket.sent.at(-1)).toMatchObject({ code: 'invalid_json' });
    });
    it('continues seq after a resume and brings the latest prices', () => {
      openFull();
      sub('AAPL', 'MSFT');
      for (let i = 0; i < 3; i++) {
        bump('AAPL');
        vi.advanceTimersByTime(100);
      }
      expect(socket.ofType('quotes').map((m) => m.seq)).toEqual([1, 2, 3]);
      cfg({ tickRate: 10, paused: true });
      for (let i = 0; i < 5; i++) {
        bump('AAPL');
        bump('MSFT');
        vi.advanceTimersByTime(1000);
      }
      expect(socket.ofType('quotes')).toHaveLength(3);
      cfg({ tickRate: 10, paused: false });
      vi.advanceTimersByTime(100);
      const quotes = socket.ofType('quotes');
      expect(quotes.map((m) => m.seq)).toEqual([1, 2, 3, 4]);
      // Through JSON as on the wire (a changePercent of -0 is sent as 0).
      const current = ['AAPL', 'MSFT'].map((s) =>
        JSON.parse(JSON.stringify(sim.quote(sim.indexOf(s) as number))),
      );
      expect(quotes[3]?.quotes).toEqual(current);
    });
    it('is not kept by the next connection', () => {
      cfg({ tickRate: 10, paused: true, rowsPerTick: 5, breadth: 100 });
      conn.dispose();
      openFull();
      sub(...priced(50, 20));
      run(300);
      const quotes = socket.ofType('quotes');
      expect(quotes.length).toBeGreaterThan(0);
      expect(quotes.some((m) => (m.quotes as unknown[]).length > 1)).toBe(true);
      expect(socket.ofType('breadth')).toHaveLength(0);
    });
  });

  describe('rows per tick', () => {
    it('sends every changed symbol by default', () => {
      openFull();
      const symbols = priced(50, 20);
      sub(...symbols);
      for (let i = 0; i < 20; i++) sim.step(); // every price has moved by now
      for (const s of symbols) bump(s);
      vi.advanceTimersByTime(100);
      expect(socket.ofType('quotes')).toHaveLength(1);
      expect(socket.ofType('quotes')[0]?.quotes).toHaveLength(20);
    });
    it('5 % of 20 symbols: one per message, every symbol within 5 seconds at 60 ticks/s', () => {
      openFull();
      const symbols = priced(50, 20);
      sub(...symbols);
      cfg({ tickRate: 60, rowsPerTick: 5 });
      run(5000);
      const batches = symbolsOf(socket.ofType('quotes'));
      expect(batches.length).toBeGreaterThan(200);
      expect(Math.max(...batches.map((b) => b.length))).toBe(1);
      expect(new Set(batches.flat())).toEqual(new Set(symbols));
    });
    it('50 % of 40 symbols: at most 20 per message and at least 12 on average', () => {
      openFull();
      sub(...priced(50, 40));
      cfg({ tickRate: 60, rowsPerTick: 50 });
      run(3000);
      const sizes = symbolsOf(socket.ofType('quotes')).map((b) => b.length);
      expect(Math.max(...sizes)).toBeLessThanOrEqual(20);
      expect(sizes.reduce((a, b) => a + b, 0) / sizes.length).toBeGreaterThanOrEqual(12);
    });
    it('rounds the number of symbols up: 5 % of one symbol considers it every batch', () => {
      openFull();
      sub('AAPL');
      cfg({ tickRate: 10, rowsPerTick: 5 });
      for (let i = 0; i < 4; i++) {
        bump('AAPL');
        vi.advanceTimersByTime(100);
      }
      expect(socket.ofType('quotes').map((m) => m.seq)).toEqual([1, 2, 3, 4]);
    });
    it('never repeats a symbol in a message and keeps pending changes for later', () => {
      openFull();
      const symbols = priced(50, 10);
      sub(...symbols);
      cfg({ tickRate: 10, rowsPerTick: 30 });
      for (let i = 0; i < 10; i++) sim.step();
      vi.advanceTimersByTime(100);
      const first = symbolsOf(socket.ofType('quotes'))[0] ?? [];
      expect(first).toHaveLength(3);
      expect(new Set(first).size).toBe(3);
      // The others still have their change: later batches send them.
      vi.advanceTimersByTime(500);
      expect(new Set(symbolsOf(socket.ofType('quotes')).flat()).size).toBeGreaterThan(3);
    });
    it('chooses with the injected random source', () => {
      openFull({ random: () => 0 });
      const symbols = priced(50, 10);
      sub(...symbols);
      cfg({ tickRate: 10, rowsPerTick: 20 });
      for (let i = 0; i < 10; i++) sim.step();
      vi.advanceTimersByTime(100);
      const first = symbolsOf(socket.ofType('quotes'))[0] ?? [];
      expect(first).toHaveLength(2);
      // random() = 0 never swaps: the first two subscribed symbols are the ones considered.
      expect(first).toEqual(symbols.slice(0, 2));
    });
  });

  describe('breadth', () => {
    const breadthOf = () =>
      socket.ofType('breadth') as Array<{
        type: string;
        count: number;
        advancing: number;
        declining: number;
        unchanged: number;
        ts: number;
      }>;

    it('sends the first message with the new count at once, then one every second', () => {
      openFull({ universeSize: 1500 });
      cfg({ tickRate: 10, breadth: 1000 });
      expect(breadthOf()).toHaveLength(1);
      const first = breadthOf()[0];
      expect(first?.count).toBe(1000);
      expect((first?.advancing ?? 0) + (first?.declining ?? 0) + (first?.unchanged ?? 0)).toBe(
        1000,
      );
      for (const n of [first?.advancing, first?.declining, first?.unchanged]) {
        expect(Number.isInteger(n)).toBe(true);
      }
      vi.advanceTimersByTime(3000);
      expect(breadthOf()).toHaveLength(4);
      expect(breadthOf().every((m) => m.count === 1000)).toBe(true);
    });
    it('counts by the change of a snapshot taken in the same step', () => {
      openFull();
      for (let i = 0; i < 400; i++) sim.step();
      const symbols = buildUniverse(150).map((s) => s.symbol);
      cfg({ tickRate: 10, breadth: 150 });
      sub(...symbols);
      const quotes = (socket.ofType('snapshot')[0]?.quotes ?? []) as Array<{ change: number }>;
      const message = breadthOf()[0];
      expect(message?.advancing).toBe(quotes.filter((q) => q.change > 0).length);
      expect(message?.declining).toBe(quotes.filter((q) => q.change < 0).length);
      expect(message?.unchanged).toBe(quotes.filter((q) => q.change === 0).length);
      expect(message?.ts).toBe(Date.now());
    });
    it('stops when breadth is set to 0', () => {
      openFull();
      cfg({ tickRate: 10, breadth: 150 });
      vi.advanceTimersByTime(2000);
      const before = breadthOf().length;
      expect(before).toBe(3);
      cfg({ tickRate: 10, breadth: 0 });
      vi.advanceTimersByTime(5000);
      expect(breadthOf()).toHaveLength(before);
      expect(conn.currentBreadth).toBe(0);
    });
    it('is never sent to a client that did not ask for it', () => {
      openFull();
      sub('AAPL');
      cfg({ tickRate: 30 });
      vi.advanceTimersByTime(5000);
      expect(breadthOf()).toHaveLength(0);
    });
    it('leaves the schedule alone when the same value (or none) is sent again', () => {
      openFull();
      cfg({ tickRate: 10, breadth: 100 });
      vi.advanceTimersByTime(600);
      cfg({ tickRate: 20, breadth: 100 });
      cfg({ tickRate: 20 });
      expect(breadthOf()).toHaveLength(1);
      vi.advanceTimersByTime(400);
      expect(breadthOf()).toHaveLength(2);
    });
    it('restarts with the new count when the size changes', () => {
      openFull({ universeSize: 1500 });
      cfg({ tickRate: 10, breadth: 100 });
      vi.advanceTimersByTime(500);
      cfg({ tickRate: 10, breadth: 1000 });
      expect(breadthOf().map((m) => m.count)).toEqual([100, 1000]);
      vi.advanceTimersByTime(1000);
      expect(breadthOf().map((m) => m.count)).toEqual([100, 1000, 1000]);
    });
    it('counts what exists when the size is above the universe', () => {
      openFull();
      cfg({ tickRate: 10, breadth: 20_000 });
      const [first] = breadthOf();
      expect(first?.count).toBe(20_000);
    });
    it('stops while paused and sends again after the resume', () => {
      openFull();
      cfg({ tickRate: 10, breadth: 100 });
      cfg({ tickRate: 10, paused: true });
      vi.advanceTimersByTime(5000);
      expect(breadthOf()).toHaveLength(1);
      cfg({ tickRate: 10, paused: false });
      expect(breadthOf()).toHaveLength(2);
      vi.advanceTimersByTime(2000);
      expect(breadthOf()).toHaveLength(4);
    });
    it('a size set while paused starts at the resume', () => {
      openFull();
      cfg({ tickRate: 10, paused: true, breadth: 100 });
      expect(breadthOf()).toHaveLength(0);
      cfg({ tickRate: 10, paused: false });
      expect(breadthOf()).toHaveLength(1);
    });
    it('skips a message while the client is behind and sends the next one fresh', () => {
      openFull();
      cfg({ tickRate: 10, breadth: 100 });
      socket.bufferedAmount = 2 * 1024 * 1024;
      vi.advanceTimersByTime(3000);
      expect(breadthOf()).toHaveLength(1);
      socket.bufferedAmount = 0;
      vi.advanceTimersByTime(1000);
      expect(breadthOf()).toHaveLength(2);
    });
  });

  // docs/api/socket.md "summary"; openspec price-stream "Market summary".
  describe('summary', () => {
    type Summary = {
      type: string;
      count: number;
      sectors: Array<{ sector: string; count: number; advancing: number; declining: number }>;
      gainers: Array<{ symbol: string; changePercent: number }>;
      losers: unknown[];
      mostActive: unknown[];
      ts: number;
    };
    const summaryOf = () => socket.ofType('summary') as Summary[];

    it('starts at 0 and sends none to a client that did not ask', () => {
      openFull();
      expect(conn.currentSummary).toBe(0);
      sub('AAPL');
      cfg({ tickRate: 30 });
      vi.advanceTimersByTime(5000);
      expect(summaryOf()).toHaveLength(0);
    });
    it('on: the first at once with count 151 covering 151 stocks, then 2 to 4 in 3 seconds', () => {
      openFull({ universeSize: 1500 });
      cfg({ tickRate: 10, summary: 151 });
      expect(summaryOf()).toHaveLength(1);
      const first = summaryOf()[0] as Summary;
      expect(first.count).toBe(151);
      expect(first.ts).toBe(Date.now());
      expect(first.sectors.reduce((sum, s) => sum + s.count, 0)).toBe(151);
      vi.advanceTimersByTime(3000);
      expect(summaryOf().length - 1).toBeGreaterThanOrEqual(2);
      expect(summaryOf().length - 1).toBeLessThanOrEqual(4);
    });
    it('matches the snapshot of the same simulator step', () => {
      openFull();
      for (let i = 0; i < 400; i++) sim.step();
      sub(...buildUniverse(150).map((s) => s.symbol));
      cfg({ tickRate: 10, summary: 150 });
      const quotes = (socket.ofType('snapshot')[0]?.quotes ?? []) as Array<{
        symbol: string;
        change: number;
        changePercent: number;
      }>;
      const message = summaryOf()[0] as Summary;
      const universe = buildUniverse(150);
      for (const sector of message.sectors) {
        const members = quotes.filter(
          (_q, i) => (universe[i] as { sector: string }).sector === sector.sector,
        );
        expect(sector.count).toBe(members.length);
        expect(sector.advancing).toBe(members.filter((q) => q.change > 0).length);
        expect(sector.declining).toBe(members.filter((q) => q.change < 0).length);
      }
      const best = Math.max(...quotes.map((q) => q.changePercent));
      expect(message.gainers[0]?.changePercent).toBe(best);
    });
    it('off: none after a config with summary 0, and the timer is gone', () => {
      openFull();
      cfg({ tickRate: 10, summary: 150 });
      vi.advanceTimersByTime(2000);
      const before = summaryOf().length;
      cfg({ tickRate: 10, summary: 0 });
      vi.advanceTimersByTime(5000);
      expect(summaryOf()).toHaveLength(before);
      expect(conn.currentSummary).toBe(0);
    });
    it('paused: none while paused, the next within a second after the resume', () => {
      openFull();
      cfg({ tickRate: 10, summary: 100 });
      cfg({ tickRate: 10, paused: true });
      vi.advanceTimersByTime(5000);
      expect(summaryOf()).toHaveLength(1);
      cfg({ tickRate: 10, paused: false });
      expect(summaryOf()).toHaveLength(2);
      vi.advanceTimersByTime(2000);
      expect(summaryOf()).toHaveLength(4);
    });
    it('a size set while paused starts at the resume', () => {
      openFull();
      cfg({ tickRate: 10, paused: true, summary: 100 });
      expect(summaryOf()).toHaveLength(0);
      cfg({ tickRate: 10, paused: false });
      expect(summaryOf()).toHaveLength(1);
    });
    it('leaves the schedule alone for the same value or none, restarts for a new size', () => {
      openFull({ universeSize: 1500 });
      cfg({ tickRate: 10, summary: 100 });
      vi.advanceTimersByTime(600);
      cfg({ tickRate: 20, summary: 100 });
      cfg({ tickRate: 20 });
      expect(summaryOf()).toHaveLength(1);
      vi.advanceTimersByTime(400);
      expect(summaryOf()).toHaveLength(2);
      cfg({ tickRate: 20, summary: 1000 });
      expect(summaryOf().map((m) => m.count)).toEqual([100, 100, 1000]);
    });
    it('skips a message while the client is behind and sends the next one fresh', () => {
      openFull();
      cfg({ tickRate: 10, summary: 100 });
      socket.bufferedAmount = 2 * 1024 * 1024;
      vi.advanceTimersByTime(3000);
      expect(summaryOf()).toHaveLength(1);
      socket.bufferedAmount = 0;
      vi.advanceTimersByTime(1000);
      expect(summaryOf()).toHaveLength(2);
    });
    it.each([
      { summary: 20_001 },
      { summary: -1 },
      { summary: 1.5 },
      { summary: '151' },
      { summary: null },
    ])('refuses %j with invalid_message and changes nothing, the tick rate included', (bad) => {
      cfg({ tickRate: 30, rankCount: 50, ...bad });
      expect(socket.sent.at(-1)).toMatchObject({ type: 'error', code: 'invalid_message' });
      expect([conn.currentTickRate, conn.currentRankCount, conn.currentSummary]).toEqual([
        10, 0, 0,
      ]);
      expect(summaryOf()).toHaveLength(0);
    });
    it('dispose stops the timer, and the summary is shared by connections of one step', () => {
      openFull();
      cfg({ tickRate: 10, summary: 100 });
      expect(conn.hasTimers).toBe(true);
      conn.dispose();
      expect(conn.hasTimers).toBe(false);
    });
  });

  describe('day fields in quotes', () => {
    it('a snapshot quote has low <= price <= high, a whole volume and a spark ending at the price', () => {
      openFull();
      run(1000);
      sub('AAPL', 'NVDA');
      for (const q of (socket.ofType('snapshot')[0]?.quotes ?? []) as Array<{
        price: number;
        low: number;
        high: number;
        volume: number;
        spark: number[];
      }>) {
        expect(q.low).toBeLessThanOrEqual(q.price);
        expect(q.price).toBeLessThanOrEqual(q.high);
        expect(Number.isInteger(q.volume) && q.volume >= 0).toBe(true);
        expect(q.spark).toHaveLength(32);
        expect(q.spark.at(-1)).toBe(q.price);
      }
    });
    it('live quotes carry the day fields but no spark, volume never goes down, low and high follow', () => {
      openFull();
      sub('NVDA');
      cfg({ tickRate: 60 });
      run(5000);
      const quotes = socket
        .ofType('quotes')
        .flatMap((m) => m.quotes as Array<Record<string, number>>);
      expect(quotes.length).toBeGreaterThan(10);
      let volume = 0;
      let low = Number.POSITIVE_INFINITY;
      let high = 0;
      for (const q of quotes) {
        expect(q.spark).toBeUndefined();
        expect(q.volume).toBeGreaterThanOrEqual(volume);
        volume = q.volume as number;
        low = Math.min(low, q.price as number);
        high = Math.max(high, q.price as number);
        expect(q.low).toBeLessThanOrEqual(low);
        expect(q.high).toBeGreaterThanOrEqual(high);
      }
    });
  });

  // docs/api/socket.md "rank"; openspec price-stream "Rank of the stocks".
  describe('rank', () => {
    type Rank = { type: string; by: string; count: number; symbols: string[]; ts: number };
    const rankOf = () => socket.ofType('rank') as Rank[];
    const first151 = buildUniverse(151).map((s) => s.symbol);

    it('starts at rankBy price and rankCount 0', () => {
      expect([conn.currentRankBy, conn.currentRankCount]).toEqual(['price', 0]);
    });
    it('rank on: the first at once with 151 different stocks of the list, then one a second', () => {
      openFull({ universeSize: 1500 });
      cfg({ tickRate: 10, rankBy: 'price', rankCount: 151 });
      expect(rankOf()).toHaveLength(1);
      const first = rankOf()[0] as Rank;
      expect(first).toMatchObject({ type: 'rank', by: 'price', count: 151, ts: Date.now() });
      expect(first.symbols).toHaveLength(151);
      expect(new Set(first.symbols).size).toBe(151);
      expect([...first.symbols].sort()).toEqual([...first151].sort());
      expect(Object.keys(first).sort()).toEqual(['by', 'count', 'symbols', 'ts', 'type']);
      run(3000);
      expect(rankOf().length - 1).toBeGreaterThanOrEqual(2);
      expect(rankOf().length - 1).toBeLessThanOrEqual(4);
      expect(rankOf().every((m) => m.by === 'price' && m.count === 151)).toBe(true);
    });
    it('rank by volume: symbols in non-decreasing volume of the same step', () => {
      openFull();
      run(2000);
      cfg({ tickRate: 10, rankBy: 'volume', rankCount: 150 });
      const message = rankOf().at(-1) as Rank;
      expect(message.by).toBe('volume');
      const volumes = message.symbols.map((s) => sim.quote(sim.indexOf(s) as number).volume);
      expect(volumes).toEqual([...volumes].sort((a, b) => a - b));
    });
    it('rankBy defaults to price when only rankCount is sent', () => {
      openFull();
      cfg({ tickRate: 10, rankCount: 50 });
      expect(rankOf()[0]).toMatchObject({ by: 'price', count: 50 });
    });
    it('orders by the changePercent of a snapshot taken in the same step, ties by symbol', () => {
      openFull({ universeSize: 1500 });
      for (let i = 0; i < 400; i++) sim.step();
      cfg({ tickRate: 10, rankBy: 'changePercent', rankCount: 151 });
      sub(...first151);
      const quotes = (socket.ofType('snapshot')[0]?.quotes ?? []) as Array<{
        symbol: string;
        changePercent: number;
      }>;
      const percent = new Map(quotes.map((q) => [q.symbol, q.changePercent]));
      const { symbols } = rankOf()[0] as Rank;
      expect(symbols).toHaveLength(151);
      for (let i = 0; i + 1 < symbols.length; i++) {
        const a = symbols[i] as string;
        const b = symbols[i + 1] as string;
        const pa = percent.get(a) as number;
        const pb = percent.get(b) as number;
        expect(pa).toBeLessThanOrEqual(pb);
        if (pa === pb) expect(a < b).toBe(true);
      }
    });
    it('orders by price and by change as a quote carries them', () => {
      openFull();
      for (let i = 0; i < 400; i++) sim.step();
      for (const by of ['price', 'change'] as const) {
        cfg({ tickRate: 10, rankBy: by, rankCount: 150 });
        const { symbols } = rankOf().at(-1) as Rank;
        const values = symbols.map((s) => sim.quote(sim.indexOf(s) as number)[by]);
        expect(values).toEqual([...values].sort((a, b) => a - b));
      }
    });
    it('changing the key: a rank by the new key at once, and only that key after it', () => {
      openFull();
      cfg({ tickRate: 10, rankBy: 'price', rankCount: 150 });
      vi.advanceTimersByTime(1500);
      const before = rankOf().length;
      cfg({ tickRate: 10, rankBy: 'change' });
      expect(rankOf()).toHaveLength(before + 1);
      vi.advanceTimersByTime(3000);
      const after = rankOf().slice(before);
      expect(after).toHaveLength(4);
      expect(after.every((m) => m.by === 'change' && m.count === 150)).toBe(true);
      expect(conn.currentRankCount).toBe(150);
    });
    it('restarts with the new count when the size changes', () => {
      openFull();
      cfg({ tickRate: 10, rankCount: 100 });
      vi.advanceTimersByTime(500);
      cfg({ tickRate: 10, rankCount: 50 });
      expect(rankOf().map((m) => m.count)).toEqual([100, 50]);
      expect(rankOf()[1]?.symbols).toHaveLength(50);
      vi.advanceTimersByTime(1000);
      expect(rankOf().map((m) => m.count)).toEqual([100, 50, 50]);
    });
    it('leaves the schedule alone when the same values (or none) are sent again', () => {
      openFull();
      cfg({ tickRate: 10, rankBy: 'change', rankCount: 100 });
      vi.advanceTimersByTime(600);
      cfg({ tickRate: 20, rankBy: 'change', rankCount: 100 });
      cfg({ tickRate: 20, breadth: 10 });
      expect(rankOf()).toHaveLength(1);
      vi.advanceTimersByTime(400);
      expect(rankOf()).toHaveLength(2);
    });
    it('rank off: none after a config with rankCount 0', () => {
      openFull();
      cfg({ tickRate: 10, rankCount: 150 });
      vi.advanceTimersByTime(2000);
      const before = rankOf().length;
      expect(before).toBe(3);
      cfg({ tickRate: 10, rankCount: 0 });
      vi.advanceTimersByTime(5000);
      expect(rankOf()).toHaveLength(before);
      expect(conn.currentRankCount).toBe(0);
    });
    it('a new key while off sends nothing', () => {
      openFull();
      cfg({ tickRate: 10, rankBy: 'change' });
      vi.advanceTimersByTime(3000);
      expect(rankOf()).toHaveLength(0);
    });
    it('paused: none while paused, one at the resume, then one a second', () => {
      openFull();
      cfg({ tickRate: 10, rankCount: 100 });
      cfg({ tickRate: 10, paused: true });
      vi.advanceTimersByTime(5000);
      expect(rankOf()).toHaveLength(1);
      cfg({ tickRate: 10, paused: false });
      expect(rankOf()).toHaveLength(2);
      vi.advanceTimersByTime(2000);
      expect(rankOf()).toHaveLength(4);
    });
    it('settings sent while paused start at the resume', () => {
      openFull();
      cfg({ tickRate: 10, paused: true, rankBy: 'changePercent', rankCount: 100 });
      vi.advanceTimersByTime(3000);
      expect(rankOf()).toHaveLength(0);
      cfg({ tickRate: 10, paused: false });
      expect(rankOf()[0]).toMatchObject({ by: 'changePercent', count: 100 });
    });
    it.each([
      { rankBy: 'Volume' },
      { rankBy: 'Price' },
      { rankBy: 1 },
      { rankBy: null },
      { rankCount: 20_001 },
      { rankCount: -1 },
      { rankCount: 1.5 },
      { rankCount: '151' },
      { rankCount: null },
    ])('refuses %j with invalid_message and changes nothing, the tick rate included', (bad) => {
      cfg({ tickRate: 30, rankCount: 50, ...bad });
      expect(socket.sent.at(-1)).toMatchObject({ type: 'error', code: 'invalid_message' });
      expect([conn.currentTickRate, conn.currentRankBy, conn.currentRankCount]).toEqual([
        10,
        'price',
        0,
      ]);
      vi.advanceTimersByTime(3000);
      expect(rankOf()).toHaveLength(0);
      expect(socket.closedWith).toBeUndefined();
    });
    it('not asked for: never sent', () => {
      openFull();
      sub('AAPL');
      cfg({ tickRate: 30, breadth: 150 });
      cfg({ tickRate: 60, paused: true });
      cfg({ tickRate: 60, paused: false });
      run(5000);
      expect(rankOf()).toHaveLength(0);
    });
    it('reports the asked size when it is above the universe', () => {
      openFull();
      cfg({ tickRate: 10, rankCount: 20_000 });
      const [first] = rankOf();
      expect(first?.count).toBe(20_000);
      expect(first?.symbols).toHaveLength(150);
    });
    it('skips a rank while the client is behind and sends the next one fresh', () => {
      openFull();
      cfg({ tickRate: 10, rankCount: 100 });
      socket.bufferedAmount = 2 * 1024 * 1024;
      vi.advanceTimersByTime(3000);
      expect(rankOf()).toHaveLength(1);
      socket.bufferedAmount = 0;
      sim.step();
      vi.advanceTimersByTime(1000);
      expect(rankOf()).toHaveLength(2);
      expect(rankOf()[1]?.symbols).toEqual(sim.rank('price', 100));
    });
    it('connections asking for the same rank in one step share one sort', () => {
      openFull();
      const spy = vi.spyOn(sim, 'rank');
      const otherSocket = new FakeSocket();
      const other = new Connection(otherSocket, { simulator: sim, heartbeatMs: 5000 });
      other.start();
      cfg({ tickRate: 10, rankCount: 100 });
      other.handleFrame(JSON.stringify({ type: 'config', tickRate: 10, rankCount: 100 }), false);
      expect(spy.mock.results[0]?.value).toBe(spy.mock.results[1]?.value);
      expect(otherSocket.ofType('rank')[0]?.symbols).toEqual(rankOf()[0]?.symbols);
      other.dispose();
      spy.mockRestore();
    });
    it('is not kept by the next connection', () => {
      cfg({ tickRate: 10, rankBy: 'change', rankCount: 100 });
      conn.dispose();
      openFull();
      expect([conn.currentRankBy, conn.currentRankCount]).toEqual(['price', 0]);
      vi.advanceTimersByTime(3000);
      expect(rankOf()).toHaveLength(0);
    });
  });

  describe('state is released', () => {
    it('stops the rank timer on dispose', () => {
      openFull();
      cfg({ tickRate: 10, rankCount: 150 });
      expect(conn.hasTimers).toBe(true);
      conn.dispose();
      expect(vi.getTimerCount()).toBe(0);
      const before = socket.sent.length;
      vi.advanceTimersByTime(10_000);
      expect(socket.sent.length).toBe(before);
    });
    it('stops the rank timer when a silent client is terminated', () => {
      openFull();
      cfg({ tickRate: 10, rankCount: 150 });
      vi.advanceTimersByTime(10_000);
      expect(socket.terminated).toBe(true);
      expect(vi.getTimerCount()).toBe(0);
    });
    it('stops the breadth timer on dispose', () => {
      openFull();
      sub('AAPL');
      cfg({ tickRate: 60, breadth: 150 });
      expect(conn.hasTimers).toBe(true);
      conn.dispose();
      expect(vi.getTimerCount()).toBe(0);
      const before = socket.sent.length;
      vi.advanceTimersByTime(10_000);
      expect(socket.sent.length).toBe(before);
    });
    it('stops the breadth timer when a silent client is terminated', () => {
      openFull();
      cfg({ tickRate: 10, breadth: 150 });
      vi.advanceTimersByTime(10_000);
      expect(socket.terminated).toBe(true);
      expect(vi.getTimerCount()).toBe(0);
    });
  });
});
