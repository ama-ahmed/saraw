import { readdirSync, readFileSync } from 'node:fs';
import type { FastifyInstance } from 'fastify';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { buildApp } from '../app.ts';
import { Connection } from './connection.ts';
import { sleep, TestClient } from './test-client.ts';

let app: FastifyInstance;
let base: string;
const clients: TestClient[] = [];

async function connect(query = '?v=1'): Promise<TestClient> {
  const c = await TestClient.connect(`${base}/ws${query}`);
  clients.push(c);
  return c;
}

beforeAll(async () => {
  app = buildApp({ heartbeatMs: 100 });
  await app.listen({ port: 0, host: '127.0.0.1' });
  const address = app.server.address();
  const port = typeof address === 'object' && address ? address.port : 0;
  base = `ws://127.0.0.1:${port}`;
});
afterEach(() => {
  for (const c of clients.splice(0)) c.close();
});
afterAll(async () => {
  await app.close();
});

describe('versioned connect', () => {
  it('sends hello first for version 1', async () => {
    const c = await connect();
    await c.waitForType('hello');
    expect(c.messages[0]).toEqual({ type: 'hello', version: 1, tickRate: 10, heartbeatMs: 100 });
  });
  it.each([
    '?v=99',
    '',
    '?v=',
    '?v=abc',
    '?v=01',
    '?v=1.0',
    '?v=%2B1',
    '?v=2',
    '?v=001',
    '?v=%201',
  ])('rejects %j with unsupported_version and 4000', async (query) => {
    const c = await connect(query);
    const closed = await c.waitForClose();
    expect(closed.code).toBe(4000);
    expect(c.messages).toHaveLength(1);
    expect(c.messages[0]).toMatchObject({ type: 'error', code: 'unsupported_version' });
  });
  it('sets hello.version from the accepted version', async () => {
    const c = await connect('?v=1');
    await c.waitForType('hello');
    expect(c.messages[0]).toMatchObject({ type: 'hello', version: 1 });
  });
  it('ignores other query parameters', async () => {
    const c = await connect('?foo=1&v=1');
    await c.waitForType('hello');
  });
});

describe('subscribe over a real connection', () => {
  it('sends one snapshot before any quotes containing its symbols', async () => {
    const c = await connect();
    await c.waitForType('hello');
    c.send({ type: 'subscribe', symbols: ['AAPL', 'MSFT'] });
    await c.waitForType('quotes', 2);
    const snapshotAt = c.messages.findIndex((m) => m.type === 'snapshot');
    const firstQuotes = c.messages.findIndex((m) => m.type === 'quotes');
    expect(snapshotAt).toBeGreaterThan(0);
    expect(firstQuotes).toBeGreaterThan(snapshotAt);
    expect(c.ofType('snapshot')).toHaveLength(1);
    const seqs = c.ofType('quotes').map((m) => m.seq as number);
    expect(seqs[0]).toBe(1);
    expect(seqs[1]).toBe(2);
  });
  it('reports unknown symbols after the snapshot and stays open', async () => {
    const c = await connect();
    await c.waitForType('hello');
    c.send({ type: 'subscribe', symbols: ['AAPL', 'NOPE'] });
    await c.waitForType('error');
    // The server sends a heartbeat when a connection is idle for `heartbeatMs` (100 ms here),
    // which can land between `hello` and the snapshot: compare the order without heartbeats.
    const ordered = c.messages.filter((m) => m.type !== 'heartbeat');
    expect(ordered[1]).toMatchObject({ type: 'snapshot' });
    expect(ordered[1]?.quotes).toHaveLength(1);
    expect(ordered[2]).toMatchObject({
      type: 'error',
      code: 'unknown_symbol',
      symbols: ['NOPE'],
    });
    expect(c.closed).toBeUndefined();
  });
  it('ignores extra fields', async () => {
    const c = await connect();
    await c.waitForType('hello');
    c.send('{"type":"subscribe","symbols":["AAPL"],"source":"list"}');
    await c.waitForType('snapshot');
    expect(c.ofType('error')).toHaveLength(0);
  });
});

describe('bad client messages', () => {
  it('answers with errors and keeps the connection', async () => {
    const c = await connect();
    await c.waitForType('hello');
    c.send('hello there');
    c.send('{"type":"subscribe","symbols":"AAPL"}');
    c.send('{"type":"order","symbol":"AAPL"}');
    await c.waitForType('error', 3);
    expect(c.ofType('error').map((m) => m.code)).toEqual([
      'invalid_json',
      'invalid_message',
      'unknown_type',
    ]);
    c.send({ type: 'subscribe', symbols: ['AAPL'] });
    await c.waitForType('snapshot');
    expect(c.closed).toBeUndefined();
  });
  it('closes with 1009 and no error for a message above 64 KB', async () => {
    const c = await connect();
    await c.waitForType('hello');
    c.send(JSON.stringify({ type: 'subscribe', symbols: ['AAPL'], pad: 'x'.repeat(70_000) }));
    const closed = await c.waitForClose();
    expect(closed.code).toBe(1009);
    expect(c.ofType('error')).toHaveLength(0);
  });
});

describe('heartbeat', () => {
  it('arrives without subscriptions', async () => {
    const c = await connect();
    await c.waitForType('heartbeat', 2, 2000);
  });
});

describe('per-connection tick rate', () => {
  it('lets one connection go faster than another', async () => {
    const a = await connect();
    const b = await connect();
    await Promise.all([a.waitForType('hello'), b.waitForType('hello')]);
    const symbols = [
      'AAPL',
      'MSFT',
      'NVDA',
      'TSLA',
      'AMZN',
      'META',
      'GOOGL',
      'JPM',
      'V',
      'MA',
      'NFLX',
      'AMD',
      'INTC',
      'ORCL',
      'CRM',
      'ADBE',
      'CSCO',
      'QCOM',
      'AVGO',
      'PYPL',
    ];
    const started = performance.now();
    a.send({ type: 'config', tickRate: 60 });
    a.send({ type: 'subscribe', symbols });
    b.send({ type: 'subscribe', symbols });
    await sleep(1000);
    const aCount = a.ofType('quotes').length;
    const bCount = b.ofType('quotes').length;
    // Rates over the time that really passed, not over a nominal one second.
    const elapsedSeconds = (performance.now() - started) / 1000;
    expect(aCount / elapsedSeconds).toBeGreaterThan(20);
    // Default rate 10 per second, plus the message the first tick may add at the start.
    expect(bCount).toBeLessThanOrEqual(Math.ceil(10 * elapsedSeconds) + 1);
    expect(bCount).toBeGreaterThan(0);
  });
});

describe('connection state', () => {
  it('stops sending after the client closes and a new connection restarts at seq 1', async () => {
    const c = await connect();
    await c.waitForType('hello');
    c.send({ type: 'subscribe', symbols: ['AAPL', 'MSFT', 'NVDA'] });
    await c.waitForType('quotes');
    c.close();
    await c.waitForClose();
    const d = await connect();
    await d.waitForType('hello');
    d.send({ type: 'subscribe', symbols: ['AAPL', 'MSFT', 'NVDA'] });
    await d.waitForType('quotes');
    expect(d.ofType('quotes')[0]?.seq).toBe(1);
  });
});

describe('client examples over a real connection', () => {
  const dir = new URL('../../../../docs/api/examples/socket/client/', import.meta.url);
  const files = readdirSync(dir).filter((f) => f.endsWith('.json'));
  it('finds every client example', () => {
    expect(files.sort()).toEqual([
      'config-rank.json',
      'config-stream.json',
      'config-summary.json',
      'config.json',
      'subscribe.json',
      'unsubscribe.json',
    ]);
  });
  for (const file of files) {
    it(`${file} is not answered with an error`, async () => {
      const c = await connect();
      await c.waitForType('hello');
      c.send(readFileSync(new URL(file, dir), 'utf8'));
      // Messages are handled in order: when the sentinel is answered, the example was handled.
      c.send('sentinel, not json');
      await c.waitForType('error');
      expect(c.ofType('error').map((m) => m.code)).toEqual(['invalid_json']);
      expect(c.closed).toBeUndefined();
    });
  }
  it('all three in a row, with their effects', async () => {
    const c = await connect();
    await c.waitForType('hello');
    for (const file of ['subscribe.json', 'config.json', 'unsubscribe.json']) {
      c.send(readFileSync(new URL(file, dir), 'utf8'));
    }
    await c.waitForType('snapshot');
    c.send('sentinel, not json');
    await c.waitForType('error');
    expect(c.ofType('error').map((m) => m.code)).toEqual(['invalid_json']);
    expect(c.ofType('snapshot')[0]?.quotes).toHaveLength(3);
  });
});

describe('a client that disconnects', () => {
  it('has its connection state disposed by the server', async () => {
    const dispose = vi.spyOn(Connection.prototype, 'dispose');
    try {
      const c = await connect();
      await c.waitForType('hello');
      c.send({ type: 'subscribe', symbols: ['AAPL', 'MSFT'] });
      await c.waitForType('snapshot');
      const before = dispose.mock.calls.length;
      c.close();
      await c.waitForClose();
      await c.waitFor(() => dispose.mock.calls.length > before);
    } finally {
      dispose.mockRestore();
    }
  });
});

describe('snapshot content over a real connection', () => {
  it('holds exactly one quote for each requested symbol', async () => {
    const c = await connect();
    await c.waitForType('hello');
    c.send({ type: 'subscribe', symbols: ['AAPL', 'MSFT'] });
    await c.waitForType('snapshot');
    const symbols = ((c.ofType('snapshot')[0]?.quotes ?? []) as Array<{ symbol: string }>).map(
      (q) => q.symbol,
    );
    expect(symbols.sort()).toEqual(['AAPL', 'MSFT']);
  });
  it('answers a repeated subscribe with a snapshot of the current quote', async () => {
    const c = await connect();
    await c.waitForType('hello');
    c.send({ type: 'subscribe', symbols: ['AAPL'] });
    c.send({ type: 'subscribe', symbols: ['AAPL'] });
    await c.waitForType('snapshot', 2);
    for (const snap of c.ofType('snapshot')) {
      const quotes = snap.quotes as Array<{ symbol: string }>;
      expect(quotes.map((q) => q.symbol)).toEqual(['AAPL']);
    }
  });
});

describe('stream settings over a real connection', () => {
  const symbols = Array.from({ length: 20 }, (_, i) => `ZAAA${String.fromCharCode(65 + i)}`);
  // Messages are handled in order: when the sentinel is answered, the earlier ones were handled.
  async function handled(c: TestClient) {
    const errors = c.ofType('error').length;
    c.send('sentinel, not json');
    await c.waitFor(() => c.ofType('error').length > errors);
  }

  it('pause: no quotes and no breadth until the resume, then seq continues', async () => {
    const c = await connect();
    await c.waitForType('hello');
    c.send({ type: 'config', tickRate: 60, breadth: 100 });
    c.send({ type: 'subscribe', symbols });
    await c.waitForType('quotes', 2);
    await c.waitForType('breadth');
    c.send({ type: 'config', tickRate: 60, paused: true, breadth: 100 });
    await handled(c);
    // A message already on its way may still arrive: count from a moment after the sentinel.
    await sleep(100);
    const quotes = c.ofType('quotes').length;
    const breadth = c.ofType('breadth').length;
    const lastSeq = c.ofType('quotes').at(-1)?.seq as number;
    await sleep(1300);
    expect(c.ofType('quotes')).toHaveLength(quotes);
    expect(c.ofType('breadth')).toHaveLength(breadth);
    expect(c.ofType('heartbeat').length).toBeGreaterThan(0);
    c.send({ type: 'subscribe', symbols: ['AAPL'] });
    await c.waitForType('snapshot', 2);
    c.send({ type: 'config', tickRate: 60, paused: false, breadth: 100 });
    await c.waitFor(() => c.ofType('quotes').length > quotes);
    expect(c.ofType('quotes')[quotes]?.seq).toBe(lastSeq + 1);
    await c.waitFor(() => c.ofType('breadth').length > breadth);
  });

  it('breadth: the first message within a second, none after it is turned off', async () => {
    const c = await connect();
    await c.waitForType('hello');
    const sentAt = Date.now();
    c.send({ type: 'config', tickRate: 10, breadth: 1000 });
    await c.waitForType('breadth');
    expect(Date.now() - sentAt).toBeLessThan(1000);
    expect(c.ofType('breadth')[0]).toMatchObject({ count: 1000 });
    c.send({ type: 'config', tickRate: 10, breadth: 0 });
    await handled(c);
    await sleep(50);
    const count = c.ofType('breadth').length;
    await sleep(1300);
    expect(c.ofType('breadth')).toHaveLength(count);
  });

  it('rank: the first within a second over the stocks of the list, none after it is off', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/stocks?count=151' });
    const listed = (res.json() as { stocks: Array<{ symbol: string }> }).stocks.map(
      (s) => s.symbol,
    );
    const c = await connect();
    await c.waitForType('hello');
    const sentAt = Date.now();
    c.send({ type: 'config', tickRate: 10, rankBy: 'price', rankCount: 151 });
    await c.waitForType('rank');
    expect(Date.now() - sentAt).toBeLessThan(1000);
    const first = c.ofType('rank')[0] as { by: string; count: number; symbols: string[] };
    expect(first).toMatchObject({ type: 'rank', by: 'price', count: 151 });
    expect([...first.symbols].sort()).toEqual([...listed].sort());
    c.send({ type: 'config', tickRate: 10, rankCount: 0 });
    await handled(c);
    await sleep(50);
    const count = c.ofType('rank').length;
    await sleep(1300);
    expect(c.ofType('rank')).toHaveLength(count);
  });

  it('a new connection starts from the defaults and gets no breadth', async () => {
    const first = await connect();
    await first.waitForType('hello');
    first.send({ type: 'config', tickRate: 60, paused: true, rowsPerTick: 5, breadth: 1000 });
    await handled(first);
    first.close();
    const c = await connect();
    await c.waitForType('hello');
    c.send({ type: 'subscribe', symbols });
    await c.waitForType('quotes', 2);
    expect(c.ofType('breadth')).toHaveLength(0);
    const most = Math.max(...c.ofType('quotes').map((m) => (m.quotes as unknown[]).length));
    expect(most).toBeGreaterThan(1);
  });
});
