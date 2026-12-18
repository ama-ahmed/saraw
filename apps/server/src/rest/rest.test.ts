import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { buildApp } from '../app.ts';
import { buildUniverse, parseStockCount } from '../market/universe.ts';
import { SYMBOL_PATTERN } from '../protocol/index.ts';
import { TestClient } from '../socket/test-client.ts';
import { parseCorsOrigin } from './cors.ts';
import { matchesEtag } from './routes.ts';

function example(name: string): unknown {
  const url = new URL(`../../../../docs/api/examples/rest/${name}`, import.meta.url);
  return JSON.parse(readFileSync(url, 'utf8'));
}

type Kind = 'string' | 'number' | 'integer' | 'boolean' | 'null';
/** Field names and value kinds. Numbers are told apart by the type the document gives. */
function shapeOf(value: unknown, integers: readonly string[] = [], path = ''): unknown {
  if (value === null) return 'null' satisfies Kind;
  if (Array.isArray(value))
    return value.length === 0 ? [] : [shapeOf(value[0], integers, `${path}[]`)];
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

describe('GET /api/stocks', () => {
  it('lists the default universe, each symbol once, with valid entries', async () => {
    const app = buildApp();
    const res = await app.inject({ method: 'GET', url: '/api/stocks' });
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toMatch(/^application\/json/);
    const body = res.json<{ stocks: { symbol: string; name: string; sector: string }[] }>();
    expect(body.stocks).toHaveLength(buildUniverse().length);
    expect(new Set(body.stocks.map((s) => s.symbol)).size).toBe(body.stocks.length);
    for (const s of body.stocks) {
      expect(s.symbol).toMatch(SYMBOL_PATTERN);
      expect(s.name.length).toBeGreaterThan(0);
      expect(s.sector.length).toBeGreaterThan(0);
    }
    await app.close();
  });

  it('lists 5,000 unique stocks when STOCK_COUNT is 5,000', async () => {
    const app = buildApp({ stockCount: 5000 });
    const res = await app.inject({ method: 'GET', url: '/api/stocks' });
    const body = res.json<{ stocks: { symbol: string }[] }>();
    expect(body.stocks).toHaveLength(5000);
    expect(new Set(body.stocks.map((s) => s.symbol)).size).toBe(5000);
    await app.close();
  });

  it('has the same fields and types as its example, and only documented fields', async () => {
    const app = buildApp();
    const res = await app.inject({ method: 'GET', url: '/api/stocks' });
    expect(shapeOf(res.json())).toEqual(shapeOf(example('get-api-stocks.json')));
    for (const s of res.json<{ stocks: object[] }>().stocks) {
      expect(Object.keys(s).sort()).toEqual([
        'averageVolume',
        'marketCap',
        'name',
        'sector',
        'symbol',
      ]);
    }
    await app.close();
  });

  it('the shape check tells integers from floats by the documented type', () => {
    expect(shapeOf({ n: 1 }, ['.n'])).not.toEqual(shapeOf({ n: 1.5 }, ['.n']));
    expect(shapeOf({ n: 1 })).toEqual(shapeOf({ n: 1.5 }));
  });

  it('every listed stock can be subscribed on the socket', async () => {
    const app = buildApp({ universe: buildUniverse(parseStockCount('20')) });
    await app.listen({ port: 0, host: '127.0.0.1' });
    const address = app.server.address();
    const port = typeof address === 'object' && address ? address.port : 0;
    const list = await (await fetch(`http://127.0.0.1:${port}/api/stocks`)).json();
    const symbols = (list as { stocks: { symbol: string }[] }).stocks.map((s) => s.symbol);
    expect(symbols).toHaveLength(20);
    const client = await TestClient.connect(`ws://127.0.0.1:${port}/ws?v=1`);
    await client.waitForType('hello');
    client.send({ type: 'subscribe', symbols });
    await client.waitForType('snapshot');
    const snapshot = client.ofType('snapshot')[0] as { quotes: { symbol: string }[] };
    expect(snapshot.quotes.map((q) => q.symbol).sort()).toEqual([...symbols].sort());
    expect(client.ofType('error')).toHaveLength(0);
    client.close();
    await app.close();
  });
});

describe('revalidation', () => {
  async function get(headers: Record<string, string> = {}, stockCount?: number) {
    const app = buildApp({ stockCount });
    const res = await app.inject({ method: 'GET', url: '/api/stocks', headers });
    await app.close();
    return res;
  }

  it('has an ETag and Cache-Control: no-cache', async () => {
    const res = await get();
    expect(res.headers.etag).toMatch(/^"[0-9a-f]+"$/);
    expect(res.headers['cache-control']).toBe('no-cache');
  });

  it.each([
    ['the exact tag', (e: string) => e],
    ['a weak tag', (e: string) => `W/${e}`],
    ['a list holding it', (e: string) => `"other", ${e}`],
    ['a star', () => '*'],
  ])('answers 304 with an empty body for %s', async (_name, make) => {
    const app = buildApp();
    const first = await app.inject({ method: 'GET', url: '/api/stocks' });
    const etag = String(first.headers.etag);
    const res = await app.inject({
      method: 'GET',
      url: '/api/stocks',
      headers: { 'if-none-match': make(etag) },
    });
    expect(res.statusCode).toBe(304);
    expect(res.body).toBe('');
    expect(res.headers.etag).toBe(etag);
    expect(res.headers['cache-control']).toBe('no-cache');
    await app.close();
  });

  it('answers 200 with the full list for a stale tag', async () => {
    const res = await get({ 'if-none-match': '"stale"' });
    expect(res.statusCode).toBe(200);
    expect(res.json<{ stocks: unknown[] }>().stocks.length).toBeGreaterThan(0);
    expect(res.headers.etag).toBeDefined();
  });

  it('gives the same tag on every start and another for another universe', async () => {
    const a = await get();
    const b = await get();
    const big = await get({}, 5000);
    expect(a.headers.etag).toBe(b.headers.etag);
    expect(big.headers.etag).not.toBe(a.headers.etag);
  });

  it('matchesEtag ignores a W/ prefix and handles lists', () => {
    expect(matchesEtag(undefined, '"a"')).toBe(false);
    expect(matchesEtag('W/"a"', '"a"')).toBe(true);
    expect(matchesEtag('"b",W/"a"', '"a"')).toBe(true);
    expect(matchesEtag('"b"', '"a"')).toBe(false);
  });
});

describe('CORS_ORIGIN', () => {
  const origin = 'https://app.example.com';

  it('allows the exact origin and varies on Origin', async () => {
    const app = buildApp({ corsOrigin: origin });
    const res = await app.inject({ method: 'GET', url: '/api/stocks', headers: { origin } });
    expect(res.headers['access-control-allow-origin']).toBe(origin);
    expect(res.headers.vary).toMatch(/Origin/);
    expect(res.headers['access-control-allow-credentials']).toBeUndefined();
    await app.close();
  });

  it('gives no allow header to another origin or none, but still varies', async () => {
    const app = buildApp({ corsOrigin: origin });
    for (const headers of [{ origin: 'https://evil.example.com' }, {}]) {
      const res = await app.inject({ method: 'GET', url: '/api/stocks', headers });
      expect(res.headers['access-control-allow-origin']).toBeUndefined();
      expect(res.headers.vary).toMatch(/Origin/);
    }
    await app.close();
  });

  it('is on 304 and error responses too, and not on /health', async () => {
    const app = buildApp({ corsOrigin: origin });
    const first = await app.inject({ method: 'GET', url: '/api/stocks' });
    const notModified = await app.inject({
      method: 'GET',
      url: '/api/stocks',
      headers: { origin, 'if-none-match': String(first.headers.etag) },
    });
    expect(notModified.statusCode).toBe(304);
    expect(notModified.headers['access-control-allow-origin']).toBe(origin);
    const missing = await app.inject({ method: 'GET', url: '/api/nope', headers: { origin } });
    expect(missing.statusCode).toBe(404);
    expect(missing.headers['access-control-allow-origin']).toBe(origin);
    const health = await app.inject({ method: 'GET', url: '/health', headers: { origin } });
    expect(health.headers['access-control-allow-origin']).toBeUndefined();
    await app.close();
  });

  it('sends nothing when not configured', async () => {
    const app = buildApp();
    const res = await app.inject({ method: 'GET', url: '/api/stocks', headers: { origin } });
    expect(res.headers['access-control-allow-origin']).toBeUndefined();
    // Only the stock list's own `Vary: Accept-Encoding`: no `Origin`.
    expect(res.headers.vary).toBe('Accept-Encoding');
    const health = await app.inject({ method: 'GET', url: '/health', headers: { origin } });
    expect(health.headers.vary).toBeUndefined();
    await app.close();
  });

  it('parses origins and refuses anything else', () => {
    expect(parseCorsOrigin(undefined)).toBeUndefined();
    expect(parseCorsOrigin('https://app.example.com/')).toBe('https://app.example.com');
    expect(parseCorsOrigin('http://localhost:5173')).toBe('http://localhost:5173');
    expect(parseCorsOrigin('HTTPS://App.Example.com:443')).toBe('https://app.example.com');
    for (const bad of [
      'not a url',
      '*',
      'https://a.com/path',
      'https://a.com,https://b.com',
      'ftp://a.com',
      'https://a.com//',
      'https://a.com?x=1',
    ]) {
      expect(() => parseCorsOrigin(bad), bad).toThrow(
        /CORS_ORIGIN must be an origin such as https:\/\/app\.example\.com/,
      );
    }
  });
});

describe('GET /api/stocks/{symbol}/history', () => {
  const NOW = 1_797_521_234_567;
  const build = (corsOrigin?: string) => buildApp({ simulator: { now: () => NOW }, corsOrigin });
  // Prices held still: the draw is above moveShare, so no step moves any symbol. Use it in tests
  // that compare two responses or two prices from separate requests.
  const buildStill = () =>
    buildApp({ simulator: { now: () => NOW, random: () => 0.99, moveShare: 0.5 } });
  const get = (app: ReturnType<typeof buildApp>, url: string, origin?: string) =>
    app.inject({ method: 'GET', url, headers: origin ? { origin } : {} });

  it('answers a week of AAPL and a symbol with a dot', async () => {
    const app = build();
    const week = await get(app, '/api/stocks/AAPL/history?range=1W');
    expect(week.statusCode).toBe(200);
    expect(week.headers['content-type']).toMatch(/^application\/json/);
    const body = week.json<{ symbol: string; range: string; intervalMs: number }>();
    expect([body.symbol, body.range, body.intervalMs]).toEqual(['AAPL', '1W', 1_800_000]);
    const dot = await get(app, '/api/stocks/BRK.B/history?range=1D');
    expect(dot.statusCode).toBe(200);
    expect(dot.json<{ symbol: string }>().symbol).toBe('BRK.B');
    await app.close();
  });

  it('has the same fields and types as its example', async () => {
    const app = build();
    const res = await get(app, '/api/stocks/AAPL/history?range=1D');
    const integers = ['.intervalMs', '.points[].ts'];
    const expected = shapeOf(example('get-api-stocks-symbol-history.json'), integers);
    expect(shapeOf(res.json(), integers)).toEqual(expected);
    // Every point, not only the first, has the example's shape.
    const point = (example('get-api-stocks-symbol-history.json') as { points: unknown[] })
      .points[0];
    for (const p of res.json<{ points: unknown[] }>().points) {
      expect(shapeOf(p, ['.ts'])).toEqual(shapeOf(point, ['.ts']));
    }
    await app.close();
  });

  it('ignores extra query parameters', async () => {
    const app = buildStill();
    const plain = await get(app, '/api/stocks/AAPL/history?range=1D');
    const extra = await get(app, '/api/stocks/AAPL/history?range=1D&foo=bar');
    expect(extra.statusCode).toBe(200);
    expect(extra.body).toBe(plain.body);
    await app.close();
  });

  it('ends at the simulator price for every range, once the simulator has moved and holds still', async () => {
    // Moving: the draw sits under moveShare, so every symbol steps down. Holding: it sits above,
    // so none moves and the price stays the same for the rest of the test.
    let draw = 0.45;
    const app = buildApp({
      simulator: { now: () => NOW, random: () => draw, moveShare: 0.5, stepMs: 1 },
    });
    await app.listen({ port: 0, host: '127.0.0.1' });
    const address = app.server.address();
    const port = typeof address === 'object' && address ? address.port : 0;
    const base = `http://127.0.0.1:${port}`;
    const reference = buildUniverse().find((s) => s.symbol === 'AAPL')?.referencePrice ?? 0;
    const last = async (range: string) => {
      const res = await fetch(`${base}/api/stocks/AAPL/history?range=${range}`);
      return ((await res.json()) as { points: { price: number }[] }).points.at(-1)?.price;
    };
    await expect.poll(async () => (await last('1D')) !== reference, { timeout: 5000 }).toBe(true);
    draw = 0.9;
    // Wait for any step already scheduled to finish, then read the held price.
    await new Promise((resolve) => setTimeout(resolve, 20));
    const client = await TestClient.connect(`ws://127.0.0.1:${port}/ws?v=1`);
    await client.waitForType('hello');
    client.send({ type: 'subscribe', symbols: ['AAPL'] });
    await client.waitForType('snapshot');
    const snapshot = client.ofType('snapshot')[0] as { quotes: { price: number }[] };
    const held = snapshot.quotes[0]?.price;
    expect(held).not.toBe(reference);
    for (const range of ['1D', '1W', '1M', '1Y']) {
      expect(await last(range), range).toBe(held);
    }
    client.close();
    await app.close();
  });

  it.each([
    ['1D', 'public, max-age=60'],
    ['1W', 'public, max-age=300'],
    ['1M', 'public, max-age=900'],
    ['1Y', 'public, max-age=3600'],
  ])('caches %s with %s', async (range, header) => {
    const app = build();
    const res = await get(app, `/api/stocks/AAPL/history?range=${range}`);
    expect(res.headers['cache-control']).toBe(header);
    await app.close();
  });

  it.each([
    '/api/stocks/AAPL/history',
    '/api/stocks/AAPL/history?range=',
    '/api/stocks/AAPL/history?range=1d',
    '/api/stocks/AAPL/history?range=2D',
    '/api/stocks/AAPL/history?range=1D&range=1W',
  ])('answers 400 bad_request naming range for %s', async (url) => {
    const app = build();
    const res = await get(app, url);
    expect(res.statusCode).toBe(400);
    const body = res.json<{ code: string; message: string }>();
    expect(body.code).toBe('bad_request');
    expect(body.message).toMatch(/range/);
    expect(body.message).not.toMatch(/body/i);
    expect(shapeOf(body)).toEqual(shapeOf(example('error-bad-request.json')));
    expect(res.headers['cache-control'] ?? '').not.toMatch(/max-age/);
    await app.close();
  });

  it.each([
    ['NOPE', 'NOPE'],
    ['aapl', 'aapl'],
    ['a symbol of 101 letters', 'A'.repeat(101)],
    ['a symbol of 1,001 letters', 'A'.repeat(1_001)],
    ['a symbol of 5,000 letters', 'A'.repeat(5_000)],
  ])('answers 404 not_found for %s', async (_name, symbol) => {
    const app = build();
    const res = await get(app, `/api/stocks/${symbol}/history?range=1D`);
    expect(res.statusCode).toBe(404);
    const body = res.json<{ code: string; message: string }>();
    expect(body.code).toBe('not_found');
    expect(body.message.startsWith(`No stock with the symbol ${symbol.slice(0, 4)}`)).toBe(true);
    expect(body.message).not.toMatch(/endpoint/i);
    expect(shapeOf(body)).toEqual(shapeOf(example('error-not-found.json')));
    expect(res.headers['cache-control'] ?? '').not.toMatch(/max-age/);
    await app.close();
  });

  it('names a symbol of 101 letters in the 404 message, not an endpoint', async () => {
    const app = build();
    const symbol = 'A'.repeat(101);
    const res = await get(app, `/api/stocks/${symbol}/history?range=1D`);
    expect(res.statusCode).toBe(404);
    const body = res.json<{ code: string; message: string }>();
    expect(body.code).toBe('not_found');
    expect(body.message.startsWith('No stock with the symbol AAAA')).toBe(true);
    expect(body.message).toBe(`No stock with the symbol ${symbol}`);
    expect(body.message).not.toMatch(/endpoint/i);
    expect(shapeOf(body)).toEqual(shapeOf(example('error-not-found.json')));
    await app.close();
  });

  it('names the symbol in the 404 message, not a bad URL', async () => {
    const app = build();
    const res = await get(app, '/api/stocks/NOPE/history?range=1D');
    const { message } = res.json<{ message: string }>();
    expect(message).toMatch(/NOPE/);
    expect(message).not.toMatch(/valid URL/);
    await app.close();
  });

  it('checks the symbol before the range', async () => {
    const app = build();
    const res = await get(app, '/api/stocks/NOPE/history?range=2D');
    expect(res.statusCode).toBe(404);
    expect(res.json<{ code: string }>().code).toBe('not_found');
    await app.close();
  });

  it('has the CORS headers on a 200 and a 404', async () => {
    const origin = 'https://app.example.com';
    const app = build(origin);
    for (const url of ['/api/stocks/AAPL/history?range=1D', '/api/stocks/NOPE/history?range=1D']) {
      const res = await get(app, url, origin);
      expect(res.headers['access-control-allow-origin']).toBe(origin);
      expect(res.headers.vary).toMatch(/Origin/);
    }
    await app.close();
  });
});

describe('REST error messages', () => {
  const origin = 'https://app.example.com';

  async function post(headers: Record<string, string>, payload: string) {
    const app = buildApp({ corsOrigin: origin });
    app.post('/api/echo', async () => ({ ok: true }));
    const res = await app.inject({ method: 'POST', url: '/api/echo', headers, payload });
    await app.close();
    return res;
  }

  it('says the body could not be read for invalid JSON, empty JSON and an unknown media type', async () => {
    const cases: [Record<string, string>, string][] = [
      [{ 'content-type': 'application/json' }, '{bad'],
      [{ 'content-type': 'application/json' }, ''],
      [{ 'content-type': 'application/x-nope' }, 'x'],
    ];
    for (const [headers, payload] of cases) {
      const res = await post(headers, payload);
      expect(res.statusCode).toBe(400);
      const body = res.json<{ code: string; message: string }>();
      expect(body.code).toBe('bad_request');
      expect(body.message).toMatch(/^Cannot read the request body: /);
    }
  });

  it('says a body is too large', async () => {
    const res = await post({ 'content-type': 'application/json' }, `"${'x'.repeat(1_100_000)}"`);
    expect(res.statusCode).toBe(400);
    expect(res.json<{ message: string }>().message).toMatch(/too large/);
  });

  it('describes only an undecodable path as an invalid URL', async () => {
    const app = buildApp();
    const res = await app.inject({ method: 'GET', url: '/api/%zz' });
    expect(res.json<{ message: string }>().message).toMatch(/not a valid URL/);
    await app.close();
  });

  it('answers a client error on a missing endpoint with not_found', async () => {
    const app = buildApp();
    const res = await app.inject({
      method: 'POST',
      url: '/api/stocks/AAPL/history',
      headers: { 'content-type': 'application/json' },
      payload: '{bad',
    });
    expect(res.statusCode).toBe(404);
    await app.close();
  });
});

describe('REST errors', () => {
  it('answers an unknown path with not_found in the documented shape', async () => {
    const app = buildApp();
    const res = await app.inject({ method: 'GET', url: '/api/nope' });
    expect(res.statusCode).toBe(404);
    expect(res.json()).toEqual(example('error-not-found.json'));
    expect(shapeOf(res.json())).toEqual(shapeOf(example('error-not-found.json')));
    const options = await app.inject({ method: 'OPTIONS', url: '/api/stocks' });
    expect(options.statusCode).toBe(404);
    expect(options.json<{ code: string }>().code).toBe('not_found');
    await app.close();
  });

  it('answers a client error on a path with no endpoint with not_found, not 500', async () => {
    const app = buildApp();
    for (const url of ['/api/nope', '/api/stocks']) {
      const res = await app.inject({
        method: 'POST',
        url,
        headers: { 'content-type': 'application/json' },
        payload: '{bad',
      });
      expect(res.statusCode).toBe(404);
      expect(res.json<{ code: string }>().code).toBe('not_found');
    }
    await app.close();
  });

  it('answers a failure with internal_error and no stack trace', async () => {
    const app = buildApp({
      catalog: () => {
        throw new Error('boom secret');
      },
    });
    const res = await app.inject({ method: 'GET', url: '/api/stocks' });
    expect(res.statusCode).toBe(500);
    const body = res.json<{ code: string; message: string }>();
    expect(body.code).toBe('internal_error');
    expect(typeof body.message).toBe('string');
    expect(res.body).not.toMatch(/boom|secret|\bat .*\.ts|stack/);
    await app.close();
  });

  it('answers a malformed URL with bad_request, matching its example and with CORS headers', async () => {
    const origin = 'https://app.example.com';
    const app = buildApp({ corsOrigin: origin });
    const res = await app.inject({ method: 'GET', url: '/api/%zz', headers: { origin } });
    expect(res.statusCode).toBe(400);
    expect(res.json()).toEqual(example('error-bad-request.json'));
    expect(shapeOf(res.json())).toEqual(shapeOf(example('error-bad-request.json')));
    expect(res.headers['access-control-allow-origin']).toBe(origin);
    expect(res.headers.vary).toMatch(/Origin/);
    await app.close();
  });

  it('answers an unreadable body on an existing endpoint with bad_request, matching its example and with CORS headers', async () => {
    // No endpoint takes a body today, so a test-only POST route stands in for one.
    const origin = 'https://app.example.com';
    const app = buildApp({ corsOrigin: origin });
    app.post('/api/echo', async () => ({ ok: true }));
    const res = await app.inject({
      method: 'POST',
      url: '/api/echo',
      headers: { 'content-type': 'application/json', origin },
      payload: '{bad',
    });
    expect(res.statusCode).toBe(400);
    expect(res.json<{ code: string }>().code).toBe('bad_request');
    expect(shapeOf(res.json())).toEqual(shapeOf(example('error-bad-request.json')));
    expect(res.headers['access-control-allow-origin']).toBe(origin);
    expect(res.headers.vary).toMatch(/Origin/);
    await app.close();
  });

  it('matches the internal_error example', async () => {
    const app = buildApp({
      catalog: () => {
        throw new Error('boom');
      },
    });
    const res = await app.inject({ method: 'GET', url: '/api/stocks' });
    expect(res.json()).toEqual(example('error-internal-error.json'));
    await app.close();
  });

  it('leaves /health and unknown non-api paths alone', async () => {
    const app = buildApp();
    expect((await app.inject({ method: 'GET', url: '/health' })).json()).toEqual({ status: 'ok' });
    const other = await app.inject({ method: 'GET', url: '/nope' });
    expect(other.statusCode).toBe(404);
    expect(other.json()).not.toHaveProperty('code');
    await app.close();
  });
});
