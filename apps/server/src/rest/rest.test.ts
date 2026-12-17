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

  it('lists 5,000 unique stocks for the stress universe', async () => {
    const app = buildApp({ universe: buildUniverse(5000) });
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
      expect(Object.keys(s).sort()).toEqual(['name', 'sector', 'symbol']);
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
  async function get(headers: Record<string, string> = {}, count?: number) {
    const app = buildApp({ universe: buildUniverse(count) });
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
    expect(res.headers.vary).toBeUndefined();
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
