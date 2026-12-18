import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseClientFrame } from './index.ts';

const dir = new URL('../../../../docs/api/examples/socket/client/', import.meta.url);

describe('client examples from docs/api', () => {
  const files = readdirSync(dir).filter((f) => f.endsWith('.json'));
  it('has an example for every client message', () => {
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
    it(`${file} passes validation`, () => {
      const result = parseClientFrame(readFileSync(new URL(file, dir), 'utf8'), false);
      expect(result.ok).toBe(true);
    });
  }
});

describe('parseClientFrame', () => {
  const code = (raw: string, binary = false) => {
    const r = parseClientFrame(raw, binary);
    return r.ok ? 'ok' : r.code;
  };
  it('ignores unknown fields', () => {
    const r = parseClientFrame('{"type":"subscribe","symbols":["AAPL"],"source":"list"}', false);
    expect(r).toEqual({ ok: true, message: { type: 'subscribe', symbols: ['AAPL'] } });
  });
  it('maps problems to the documented codes', () => {
    expect(code('hello there')).toBe('invalid_json');
    expect(code('[]')).toBe('invalid_message');
    expect(code('{"symbols":[]}')).toBe('invalid_message');
    expect(code('{"type":5}')).toBe('invalid_message');
    expect(code('{"type":"order","symbol":"AAPL"}')).toBe('unknown_type');
    expect(code('{"type":"subscribe","symbols":"AAPL"}')).toBe('invalid_message');
    expect(code('{"type":"subscribe","symbols":[]}')).toBe('invalid_message');
    expect(code('{"type":"subscribe","symbols":["aapl"]}')).toBe('invalid_message');
    expect(code('{"type":"config","tickRate":0}')).toBe('invalid_message');
    expect(code('{"type":"config","tickRate":61}')).toBe('invalid_message');
    expect(code('{"type":"config","tickRate":2.5}')).toBe('invalid_message');
    expect(code('{"type":"config","tickRate":"30"}')).toBe('invalid_message');
    expect(code('{"type":"config","tickRate":60}')).toBe('ok');
    expect(code('{"type":"config","tickRate":1}')).toBe('ok');
    expect(code('{"type":"config","tickRate":10}', true)).toBe('invalid_message');
  });
  it('accepts the stream settings next to the tick rate, and ignores unknown fields', () => {
    const r = parseClientFrame(
      '{"type":"config","tickRate":30,"paused":true,"rowsPerTick":5,"breadth":20000,"extra":1}',
      false,
    );
    expect(r).toEqual({
      ok: true,
      message: { type: 'config', tickRate: 30, paused: true, rowsPerTick: 5, breadth: 20_000 },
    });
    expect(code('{"type":"config","tickRate":30,"breadth":0,"rowsPerTick":1}')).toBe('ok');
  });
  it('accepts the rank settings at their limits', () => {
    for (const by of ['price', 'change', 'changePercent', 'volume']) {
      const r = parseClientFrame(
        `{"type":"config","tickRate":10,"rankBy":"${by}","rankCount":20000}`,
        false,
      );
      expect(r).toEqual({
        ok: true,
        message: { type: 'config', tickRate: 10, rankBy: by, rankCount: 20_000 },
      });
    }
    expect(code('{"type":"config","tickRate":10,"rankCount":0}')).toBe('ok');
    expect(code('{"type":"config","tickRate":10,"rankBy":"change"}')).toBe('ok');
    expect(code('{"type":"config","tickRate":10,"rankBy":"volume"}')).toBe('ok');
    for (const summary of [0, 1, 20_000]) {
      expect(code(`{"type":"config","tickRate":10,"summary":${summary}}`)).toBe('ok');
    }
  });
  it('refuses a config with any unusable setting', () => {
    for (const bad of [
      '"paused":"yes"',
      '"paused":1',
      '"paused":null',
      '"rowsPerTick":0',
      '"rowsPerTick":101',
      '"rowsPerTick":2.5',
      '"rowsPerTick":"20"',
      '"rowsPerTick":null',
      '"breadth":-1',
      '"breadth":20001',
      '"breadth":1.5',
      '"breadth":"1000"',
      '"breadth":null',
      '"summary":-1',
      '"summary":20001',
      '"summary":1.5',
      '"summary":"151"',
      '"summary":null',
      '"rankBy":"Volume"',
      '"rankBy":"Price"',
      '"rankBy":1',
      '"rankBy":null',
      '"rankCount":-1',
      '"rankCount":20001',
      '"rankCount":1.5',
      '"rankCount":"151"',
      '"rankCount":null',
    ]) {
      expect(code(`{"type":"config","tickRate":60,${bad}}`), bad).toBe('invalid_message');
    }
  });
  it('requires tickRate in every config', () => {
    expect(code('{"type":"config","paused":true}')).toBe('invalid_message');
    expect(code('{"type":"config","tickRate":null,"paused":true}')).toBe('invalid_message');
  });
  it('limits symbols per message to 1000', () => {
    const many = (n: number) =>
      JSON.stringify({ type: 'subscribe', symbols: Array.from({ length: n }, () => 'AAPL') });
    expect(code(many(1000))).toBe('ok');
    expect(code(many(1001))).toBe('invalid_message');
  });
});

describe('the client example checks fail when an example and the code disagree', () => {
  it('rejects an in-memory copy of each example with a renamed or retyped field', () => {
    for (const file of readdirSync(dir).filter((f) => f.endsWith('.json'))) {
      const original = JSON.parse(readFileSync(new URL(file, dir), 'utf8')) as Record<
        string,
        unknown
      >;
      expect(parseClientFrame(JSON.stringify(original), false).ok).toBe(true);
      const field = Object.keys(original).find((k) => k !== 'type') as string;

      const renamed = { ...original, [`${field}_x`]: original[field] };
      delete renamed[field];
      expect(parseClientFrame(JSON.stringify(renamed), false).ok).toBe(false);

      const retyped = { ...original, [field]: 'AAPL' };
      expect(parseClientFrame(JSON.stringify(retyped), false).ok).toBe(false);
    }
  });
});
