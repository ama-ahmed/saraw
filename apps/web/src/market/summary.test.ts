import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it } from 'vitest';
import { FakeSocket } from './fakeSocket.ts';
import { MarketSocket } from './marketSocket.ts';
import { createDecodeStats, decode } from './protocol/decode.ts';
import { Quote } from './protocol/schemas.ts';

const example = (path: string) =>
  JSON.parse(
    readFileSync(
      new URL(`../../../../docs/api/examples/socket/${path}.json`, import.meta.url),
      'utf8',
    ),
  );

const sockets: MarketSocket[] = [];
afterEach(() => {
  for (const socket of sockets.splice(0)) socket.dispose();
});

function setup() {
  FakeSocket.reset();
  const socket = new MarketSocket({
    url: 'ws://test/ws?v=1',
    createSocket: (url) => new FakeSocket(url),
    onQuotes: () => {},
    network: { isOnline: () => true, subscribe: () => () => {} },
    logger: { warn: () => {} },
    dev: false,
    random: () => 1,
    stats: createDecodeStats(),
  });
  sockets.push(socket);
  socket.start();
  FakeSocket.last.hello();
  return socket;
}

const summaryOf = (count: number) => ({ ...example('server/summary'), count });

describe('Latest summary', () => {
  it('keeps a valid summary for the size set and tells its readers', () => {
    const socket = setup();
    let calls = 0;
    socket.subscribeSummary(() => calls++);
    socket.setSummary(20);
    FakeSocket.last.receive(summaryOf(20));
    expect(socket.getSummary()?.sectors[0]?.sector).toBe('Technology');
    expect(calls).toBe(1);
  });

  it('ignores a summary of another size (one already on its way)', () => {
    const socket = setup();
    socket.setSummary(1000);
    FakeSocket.last.receive(summaryOf(151));
    expect(socket.getSummary()).toBeNull();
  });

  it('is sent with the other settings, and clears at 0', async () => {
    const socket = setup();
    socket.setBreadth(20);
    socket.setSummary(20);
    await Promise.resolve();
    expect(FakeSocket.last.sent.at(-1)).toMatchObject({ type: 'config', breadth: 20, summary: 20 });
    FakeSocket.last.receive(summaryOf(20));
    socket.setSummary(0);
    expect(socket.getSummary()).toBeNull();
  });

  it('is kept across a disconnect', () => {
    const socket = setup();
    socket.setSummary(20);
    FakeSocket.last.receive(summaryOf(20));
    FakeSocket.last.serverClose();
    expect(socket.getSummary()).not.toBeNull();
  });

  it('is asked for again after a reconnect', async () => {
    const socket = setup();
    socket.setSummary(20);
    await Promise.resolve();
    FakeSocket.last.serverClose();
    await new Promise((resolve) => setTimeout(resolve, 600));
    FakeSocket.last.hello();
    expect(FakeSocket.last.sent[0]).toMatchObject({ type: 'config', summary: 20 });
  });

  it('refuses a size out of range', () => {
    const socket = setup();
    for (const bad of [-1, 20_001, 1.5, Number.NaN]) expect(socket.setSummary(bad)).toBe(false);
  });
});

describe('summary messages and day fields in the contract examples', () => {
  const run = (value: unknown) => decode(JSON.stringify(value), createDecodeStats(), () => {});

  it('decodes the example unchanged and drops a malformed one', () => {
    const message = example('server/summary');
    expect(run(message)).toEqual(message);
    expect(run({ ...message, sectors: [{ sector: 'Energy' }] })).toBeNull();
    expect(
      run({ ...message, mostActive: [{ symbol: 'AAPL', volume: 1.5, averageVolume: 1 }] }),
    ).toBeNull();
    expect(run({ ...message, count: 0 })).toBeNull();
  });

  it('the snapshot example carries day fields and a 32-point spark', () => {
    const snapshot = example('server/snapshot');
    for (const q of snapshot.quotes) {
      const parsed = Quote.parse(q);
      expect(parsed.spark).toHaveLength(32);
      expect(parsed.low).toBeLessThanOrEqual(parsed.price);
      expect(parsed.high).toBeGreaterThanOrEqual(parsed.price);
      expect(parsed.volume).toBeGreaterThan(0);
    }
  });

  it('a quote with a bad day field is dropped like any invalid quote', () => {
    const q = example('server/snapshot').quotes[0];
    expect(Quote.safeParse({ ...q, volume: 1.5 }).success).toBe(false);
    expect(Quote.safeParse({ ...q, spark: ['x'] }).success).toBe(false);
  });
});
