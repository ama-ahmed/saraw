import { describe, expect, it } from 'vitest';
import { readSettings } from './config.ts';

describe('readSettings', () => {
  it('defaults: port 8080, host 127.0.0.1, no CORS origin, 151 stocks', () => {
    const result = readSettings({});
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.settings.port).toBe(8080);
    expect(result.settings.host).toBe('127.0.0.1');
    expect(result.settings.corsOrigin).toBeUndefined();
    expect(result.settings.universe).toHaveLength(151);
  });

  it.each(['0', '8280', '65535'])('accepts PORT %s', (port) => {
    const result = readSettings({ PORT: port });
    expect(result.ok && result.settings.port).toBe(Number(port));
  });

  it.each(['abc', '-1', '65536', '80.5', '', '1e3', ' 80', '+80'])(
    'refuses PORT "%s" and names the range',
    (port) => {
      const result = readSettings({ PORT: port });
      expect(result.ok).toBe(false);
      if (result.ok) return;
      expect(result.problems).toHaveLength(1);
      expect(result.problems[0]).toMatch(/PORT.*whole number from 0 to 65535/);
    },
  );

  it.each(['', '   '])('refuses HOST "%s"', (host) => {
    const result = readSettings({ HOST: host });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.problems[0]).toMatch(/HOST/);
  });

  it('accepts HOST 0.0.0.0', () => {
    const result = readSettings({ HOST: '0.0.0.0' });
    expect(result.ok && result.settings.host).toBe('0.0.0.0');
  });

  it('lists every bad setting at once', () => {
    const result = readSettings({ PORT: 'abc', CORS_ORIGIN: '*', STOCK_COUNT: '0' });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.problems).toHaveLength(3);
    expect(result.problems[0]).toMatch(/PORT/);
    expect(result.problems[1]).toMatch(/CORS_ORIGIN must be an origin such as/);
    expect(result.problems[2]).toMatch(/STOCK_COUNT.*1 to 5,000/);
  });
});
