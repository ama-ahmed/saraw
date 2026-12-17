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
    expect(snaps[0]?.quotes).toEqual([
      sim.quote(sim.indexOf('AAPL') as number),
      sim.quote(sim.indexOf('MSFT') as number),
    ]);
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
    expect(snaps[1]?.quotes).toEqual([sim.quote(sim.indexOf('AAPL') as number)]);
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
