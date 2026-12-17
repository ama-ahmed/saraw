import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseClientFrame } from './index.ts';

const dir = new URL('../../../../docs/api/examples/socket/client/', import.meta.url);

describe('client examples from docs/api', () => {
  const files = readdirSync(dir).filter((f) => f.endsWith('.json'));
  it('has an example for every client message', () => {
    expect(files.sort()).toEqual(['config.json', 'subscribe.json', 'unsubscribe.json']);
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
  it('limits symbols per message to 1000', () => {
    const many = (n: number) =>
      JSON.stringify({ type: 'subscribe', symbols: Array.from({ length: n }, () => 'AAPL') });
    expect(code(many(1000))).toBe('ok');
    expect(code(many(1001))).toBe('invalid_message');
  });
});
