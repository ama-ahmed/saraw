import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { buildApp } from '../app.ts';
import { buildUniverse } from '../market/universe.ts';
import { HISTORY_RANGES } from '../protocol/index.ts';

// GET /api/stocks/{symbol} (docs/api/rest.md, "GET /api/stocks/{symbol}").

function example(name: string): unknown {
  const url = new URL(`../../../../docs/api/examples/rest/${name}`, import.meta.url);
  return JSON.parse(readFileSync(url, 'utf8'));
}

/** Field names and value kinds; numbers at the `integers` paths are told integer or float. */
function shapeOf(value: unknown, integers: readonly string[] = [], path = ''): unknown {
  if (value === null) return 'null';
  if (Array.isArray(value)) {
    return value.length === 0 ? [] : [shapeOf(value[0], integers, `${path}[]`)];
  }
  if (typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([k, v]) => [k, shapeOf(v, integers, `${path}.${k}`)]),
    );
  }
  if (typeof value === 'number') {
    return integers.includes(path) ? (Number.isInteger(value) ? 'integer' : 'float') : 'number';
  }
  return typeof value;
}

interface Figures {
  first: number;
  low: number;
  high: number;
}
interface Summary {
  symbol: string;
  name: string;
  sector: string;
  marketCap: number;
  averageVolume: number;
  ranges: Record<string, Figures>;
}

const NOW = 1_797_521_234_567;
const build = (corsOrigin?: string) => buildApp({ simulator: { now: () => NOW }, corsOrigin });
// Prices held still (the draw is above moveShare), for tests that compare separate requests.
const buildStill = () =>
  buildApp({ simulator: { now: () => NOW, random: () => 0.99, moveShare: 0.5 } });
const get = (app: ReturnType<typeof buildApp>, url: string, origin?: string) =>
  app.inject({ method: 'GET', url, headers: origin ? { origin } : {} });

describe('GET /api/stocks/{symbol}', () => {
  it('answers a known stock with the example shape and only documented fields', async () => {
    const app = build();
    const res = await get(app, '/api/stocks/AAPL');
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toMatch(/^application\/json/);
    const integers = ['.marketCap', '.averageVolume'];
    expect(shapeOf(res.json(), integers)).toEqual(
      shapeOf(example('get-api-stocks-symbol.json'), integers),
    );
    const body = res.json<Summary>();
    expect(Object.keys(body).sort()).toEqual([
      'averageVolume',
      'marketCap',
      'name',
      'ranges',
      'sector',
      'symbol',
    ]);
    expect(Object.keys(body.ranges).sort()).toEqual([...HISTORY_RANGES].sort());
    for (const { first, low, high } of Object.values(body.ranges)) {
      expect(low).toBeLessThanOrEqual(first);
      expect(first).toBeLessThanOrEqual(high);
    }
    await app.close();
  });

  it('carries the same details as the stock list entry', async () => {
    const app = build();
    const body = (await get(app, '/api/stocks/AAPL')).json<Summary>();
    const list = (await get(app, '/api/stocks')).json<{ stocks: Omit<Summary, 'ranges'>[] }>();
    const entry = list.stocks.find((s) => s.symbol === 'AAPL');
    const { ranges: _ranges, ...details } = body;
    expect(details).toEqual(entry);
    await app.close();
  });

  it.each(HISTORY_RANGES)(
    'agrees with the %s history asked for at the same moment',
    async (range) => {
      const app = buildStill();
      const { ranges } = (await get(app, '/api/stocks/AAPL')).json<Summary>();
      const history = await get(app, `/api/stocks/AAPL/history?range=${range}`);
      const prices = history.json<{ points: { price: number }[] }>().points.map((p) => p.price);
      expect(ranges[range]).toEqual({
        first: prices[0],
        low: Math.min(...prices),
        high: Math.max(...prices),
      });
      await app.close();
    },
  );

  it('answers a stock outside the default list, and a symbol with a dot', async () => {
    const app = build();
    const far = buildUniverse(20_000)[15_000]?.symbol ?? '';
    expect(far).not.toBe('');
    const res = await get(app, `/api/stocks/${far}`);
    expect(res.statusCode).toBe(200);
    expect(res.json<Summary>().symbol).toBe(far);
    const dot = await get(app, '/api/stocks/BRK.B');
    expect(dot.statusCode).toBe(200);
    expect(dot.json<Summary>().symbol).toBe('BRK.B');
    await app.close();
  });

  it('carries Cache-Control public, max-age=60 and ignores query parameters', async () => {
    const app = buildStill();
    const plain = await get(app, '/api/stocks/AAPL');
    expect(plain.headers['cache-control']).toBe('public, max-age=60');
    const extra = await get(app, '/api/stocks/AAPL?foo=bar&range=1W');
    expect(extra.statusCode).toBe(200);
    expect(extra.body).toBe(plain.body);
    await app.close();
  });

  it.each([
    ['NOPE', 'NOPE'],
    ['aapl', 'aapl'],
    ['a symbol of 101 letters', 'A'.repeat(101)],
    ['a symbol of 5,000 letters', 'A'.repeat(5_000)],
  ])('answers 404 not_found naming the symbol for %s', async (_name, symbol) => {
    const app = build();
    const res = await get(app, `/api/stocks/${symbol}`);
    expect(res.statusCode).toBe(404);
    const body = res.json<{ code: string; message: string }>();
    expect(body.code).toBe('not_found');
    expect(body.message).toBe(`No stock with the symbol ${symbol}`);
    expect(shapeOf(body)).toEqual(shapeOf(example('error-not-found.json')));
    expect(res.headers['cache-control'] ?? '').not.toMatch(/max-age/);
    await app.close();
  });

  it('has the CORS headers on a 200 and a 404', async () => {
    const origin = 'https://app.example.com';
    const app = build(origin);
    for (const url of ['/api/stocks/AAPL', '/api/stocks/NOPE']) {
      const res = await get(app, url, origin);
      expect(res.headers['access-control-allow-origin']).toBe(origin);
      expect(res.headers.vary).toMatch(/Origin/);
    }
    await app.close();
  });
});
