import type { FastifyInstance } from 'fastify';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../app.ts';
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
  it.each(['?v=99', '', '?v=', '?v=abc'])(
    'rejects %j with unsupported_version and 4000',
    async (query) => {
      const c = await connect(query);
      const closed = await c.waitForClose();
      expect(closed.code).toBe(4000);
      expect(c.messages).toHaveLength(1);
      expect(c.messages[0]).toMatchObject({ type: 'error', code: 'unsupported_version' });
    },
  );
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
    expect(c.messages[1]).toMatchObject({ type: 'snapshot' });
    expect(c.messages[1]?.quotes).toHaveLength(1);
    expect(c.messages[2]).toMatchObject({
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
    const symbols = ['AAPL', 'MSFT', 'NVDA', 'TSLA', 'AMZN', 'META', 'GOOGL', 'JPM', 'V', 'MA'];
    a.send({ type: 'config', tickRate: 60 });
    a.send({ type: 'subscribe', symbols });
    b.send({ type: 'subscribe', symbols });
    await sleep(1000);
    expect(a.ofType('quotes').length).toBeGreaterThan(20);
    expect(b.ofType('quotes').length).toBeLessThanOrEqual(11);
    expect(b.ofType('quotes').length).toBeGreaterThan(0);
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
