import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { createDecodeStats, decode } from './decode.ts';
import { PROTOCOL_VERSION, Quote } from './schemas.ts';

const dir = new URL('../../../../../docs/api/examples/socket/server/', import.meta.url);
const silent = () => {};

function setup() {
  const stats = createDecodeStats();
  return { stats, run: (raw: unknown) => decode(raw, stats, silent) };
}

describe('contract examples', () => {
  const files = readdirSync(dir).filter((name) => name.endsWith('.json'));

  it('covers every server message type', () => {
    expect(files.sort()).toEqual([
      'breadth.json',
      'error.json',
      'heartbeat.json',
      'hello.json',
      'quotes.json',
      'rank.json',
      'snapshot.json',
      'summary.json',
    ]);
  });

  for (const file of files) {
    it(`decodes ${file} to the message it shows`, () => {
      const text = readFileSync(new URL(file, dir), 'utf8');
      const { stats, run } = setup();
      expect(run(text)).toEqual(JSON.parse(text));
      expect(stats).toEqual(createDecodeStats());
    });
  }

  it('speaks protocol version 1', () => {
    expect(PROTOCOL_VERSION).toBe(1);
  });
});

describe('validation at the boundary', () => {
  it('drops text that is not JSON and counts it', () => {
    const { stats, run } = setup();
    expect(run('not json')).toBeNull();
    expect(stats.invalid).toBe(1);
  });

  it('drops binary frames and non-objects', () => {
    const { stats, run } = setup();
    expect(run(new ArrayBuffer(4))).toBeNull();
    expect(run('42')).toBeNull();
    expect(run('{"no":"type"}')).toBeNull();
    expect(stats.invalid).toBe(3);
  });

  it('drops an unknown type without an error and counts it separately', () => {
    const { stats, run } = setup();
    expect(run('{"type":"news","headline":"..."}')).toBeNull();
    expect(stats.unknownType).toBe(1);
    expect(stats.invalid).toBe(0);
  });

  it('ignores unknown fields', () => {
    const { run } = setup();
    expect(run('{"type":"heartbeat","ts":1,"region":"eu"}')).toEqual({ type: 'heartbeat', ts: 1 });
  });

  it('drops a known type with a wrong field', () => {
    const { stats, run } = setup();
    expect(run('{"type":"heartbeat","ts":"now"}')).toBeNull();
    expect(run('{"type":"hello","version":1,"tickRate":0,"heartbeatMs":5000}')).toBeNull();
    expect(run('{"type":"quotes","seq":0,"quotes":[]}')).toBeNull();
    expect(stats.invalid).toBe(3);
  });

  it('drops one bad quote in a batch and keeps the rest', () => {
    const { stats, run } = setup();
    const message = run(
      JSON.stringify({
        type: 'quotes',
        seq: 1,
        quotes: [
          { symbol: 'AAPL', price: 231.5, change: 1, changePercent: 0.4, ts: 1 },
          { symbol: 'MSFT', price: '412.10', change: 1, changePercent: 0.2, ts: 1 },
        ],
      }),
    );
    expect(message?.type === 'quotes' && message.quotes.map((q) => q.symbol)).toEqual(['AAPL']);
    expect(stats.invalidQuotes).toBe(1);
  });

  it('drops bad quotes in a snapshot too, and rejects zero prices', () => {
    const { stats, run } = setup();
    const message = run(
      JSON.stringify({
        type: 'snapshot',
        quotes: [{ symbol: 'AAPL', price: 0, change: 0, changePercent: 0, ts: 1 }, 7],
      }),
    );
    expect(message).toEqual({ type: 'snapshot', quotes: [] });
    expect(stats.invalidQuotes).toBe(2);
  });
});

describe('rank', () => {
  const rank = (extra: Record<string, unknown> = {}) =>
    JSON.stringify({
      type: 'rank',
      by: 'price',
      count: 3,
      symbols: ['F', 'T', 'AAPL'],
      ts: 1,
      ...extra,
    });

  it('keeps the symbols in the order sent', () => {
    const { run } = setup();
    expect(run(rank())).toEqual({
      type: 'rank',
      by: 'price',
      count: 3,
      symbols: ['F', 'T', 'AAPL'],
      ts: 1,
    });
  });

  it('accepts each field the contract names', () => {
    const { run } = setup();
    for (const by of ['price', 'change', 'changePercent', 'volume']) {
      expect(run(rank({ by }))).toMatchObject({ by });
    }
  });

  it('drops a rank with a bad symbol, field, count or length, and counts it', () => {
    const { stats, run } = setup();
    expect(run(rank({ symbols: ['F', 42, 'AAPL'] }))).toBeNull();
    expect(run(rank({ symbols: ['F', 'T', 'aapl'] }))).toBeNull();
    expect(run(rank({ by: 'name' }))).toBeNull();
    expect(run(rank({ count: 0, symbols: [] }))).toBeNull();
    expect(run(rank({ count: 1.5 }))).toBeNull();
    expect(run(rank({ count: 2 }))).toBeNull();
    expect(run(rank({ ts: 'now' }))).toBeNull();
    expect(stats.invalid).toBe(7);
  });
});

describe('one validation per quote', () => {
  it('parses each quote of a batch once', () => {
    const spy = vi.spyOn(Quote, 'safeParse');
    const item = (symbol: string) => ({ symbol, price: 1, change: 0, changePercent: 0, ts: 1 });
    decode(JSON.stringify({ type: 'quotes', seq: 1, quotes: [item('A'), item('B'), item('C')] }));
    decode(JSON.stringify({ type: 'snapshot', quotes: [item('A'), item('B')] }));
    expect(spy).toHaveBeenCalledTimes(5);
    spy.mockRestore();
  });
});
