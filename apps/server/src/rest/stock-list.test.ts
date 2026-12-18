import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../app.ts';
import { buildUniverse, UNIVERSE_SIZE } from '../market/universe.ts';
import { TestClient } from '../socket/test-client.ts';
import { acceptsGzip, parseListCount } from './routes.ts';

type Entry = {
  symbol: string;
  name: string;
  sector: string;
  marketCap: number;
  averageVolume: number;
};
const entryOf = ({ symbol, name, sector, marketCap, averageVolume }: Entry) => ({
  symbol,
  name,
  sector,
  marketCap,
  averageVolume,
});

function example(name: string): unknown {
  return JSON.parse(
    readFileSync(new URL(`../../../../docs/api/examples/rest/${name}`, import.meta.url), 'utf8'),
  );
}

const shape = (value: object) => Object.keys(value).sort();
const sha = (body: string | Buffer) => createHash('sha256').update(body).digest('hex').slice(0, 16);

let app: FastifyInstance;
const get = (url: string, headers: Record<string, string> = {}) =>
  app.inject({ method: 'GET', url, headers });
const list = (res: { body: string }) => (JSON.parse(res.body) as { stocks: Entry[] }).stocks;

beforeAll(async () => {
  app = buildApp();
  await app.ready();
});
afterAll(async () => {
  await app.close();
});

describe('count', () => {
  it('takes its largest value from the universe size', async () => {
    expect(parseListCount(String(UNIVERSE_SIZE))).toBe(UNIVERSE_SIZE);
    expect(parseListCount(String(UNIVERSE_SIZE + 1))).toBeUndefined();
    expect(list(await get('/api/stocks?count=20000'))).toHaveLength(UNIVERSE_SIZE);
    expect((await get(`/api/stocks?count=${UNIVERSE_SIZE + 1}`)).statusCode).toBe(400);
  });

  it('without count answers the default list: 151 stocks, the same bytes and tag as before', async () => {
    const res = await get('/api/stocks');
    expect(res.statusCode).toBe(200);
    const stocks = buildUniverse(151).map(entryOf);
    const body = JSON.stringify({ stocks });
    expect(res.body).toBe(body);
    expect(res.headers.etag).toBe(`"${sha(body)}"`);
    expect(res.headers['content-encoding']).toBeUndefined();
  });

  it('answers 20,000 unique stocks, the real ones among them', async () => {
    const stocks = list(await get('/api/stocks?count=20000'));
    expect(stocks).toHaveLength(20_000);
    expect(new Set(stocks.map((s) => s.symbol)).size).toBe(20_000);
    expect(stocks.slice(0, 151).map((s) => s.symbol)).toEqual(
      buildUniverse(151).map((s) => s.symbol),
    );
    expect(stocks.slice(0, 151)).toEqual(buildUniverse(151).map(entryOf));
  });

  it('answers prefixes of one universe', async () => {
    const small = list(await get('/api/stocks?count=1000'));
    const big = list(await get('/api/stocks?count=5000'));
    expect(small).toHaveLength(1000);
    expect(big).toHaveLength(5000);
    expect(big.slice(0, 1000)).toEqual(small);
    expect(list(await get('/api/stocks?count=1'))).toHaveLength(1);
  });

  it('count overrides STOCK_COUNT, and equal to it gives the same body and tag', async () => {
    const big = buildApp({ stockCount: 5000 });
    const one = await big.inject({ method: 'GET', url: '/api/stocks?count=151' });
    expect(list(one)).toHaveLength(151);
    expect(one.body).toBe((await get('/api/stocks')).body);
    const plain = await big.inject({ method: 'GET', url: '/api/stocks' });
    const same = await big.inject({ method: 'GET', url: '/api/stocks?count=5000' });
    expect(list(plain)).toHaveLength(5000);
    expect(same.headers.etag).toBe(plain.headers.etag);
    await big.close();
  });

  it('entries have the fields and types of the example', async () => {
    const res = await get('/api/stocks?count=20');
    const sample = (example('get-api-stocks.json') as { stocks: Entry[] }).stocks[0] as Entry;
    for (const s of list(res)) {
      expect(shape(s)).toEqual(shape(sample));
      expect(typeof s.symbol).toBe('string');
    }
    expect(shape(res.json())).toEqual(['stocks']);
  });

  it.each([
    '0',
    '20001',
    '-5',
    '+5',
    '%2B5',
    '01',
    '1.5',
    '1e3',
    'abc',
    '',
    '%20151',
    '151%20',
    '151&count=151',
    '99999999999999999999',
  ])('refuses count=%s with 400 bad_request naming count', async (value) => {
    const res = await get(`/api/stocks?count=${value}`);
    expect(res.statusCode).toBe(400);
    const body = res.json<{ code: string; message: string }>();
    expect(body.code).toBe('bad_request');
    expect(body.message).toMatch(/count/);
    expect(shape(body)).toEqual(shape(example('error-bad-request.json') as object));
    expect(res.headers.etag).toBeUndefined();
  });

  it('refuses a bare count and checks it before If-None-Match', async () => {
    expect((await get('/api/stocks?count')).statusCode).toBe(400);
    const good = await get('/api/stocks');
    const res = await get('/api/stocks?count=0', { 'if-none-match': String(good.headers.etag) });
    expect(res.statusCode).toBe(400);
  });

  it('ignores other query parameters', async () => {
    expect((await get('/api/stocks?foo=1')).body).toBe((await get('/api/stocks')).body);
  });

  it('parseListCount takes only the documented form', () => {
    expect(parseListCount('1')).toBe(1);
    expect(parseListCount('20000')).toBe(20_000);
    for (const bad of ['0', '20001', '01', ' 1', '1 ', '+1', '1.0', '', undefined, ['1', '1'], 1]) {
      expect(parseListCount(bad)).toBeUndefined();
    }
  });
});

describe('gzip', () => {
  it('sends the 20,000-stock list gzipped, at most 300 KB, equal to the plain list', async () => {
    const plain = await get('/api/stocks?count=20000');
    const res = await get('/api/stocks?count=20000', { 'accept-encoding': 'gzip, br' });
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-encoding']).toBe('gzip');
    expect(res.headers.vary).toBe('Accept-Encoding');
    expect(res.headers['content-type']).toMatch(/^application\/json/);
    expect(res.rawPayload.length).toBeLessThanOrEqual(300 * 1024);
    console.log(`gzip 20,000 stocks: ${res.rawPayload.length} bytes of ${plain.rawPayload.length}`);
    expect(gunzipSync(res.rawPayload).toString('utf8')).toBe(plain.body);
  });

  it('sends the list as it is without Accept-Encoding, and says it varies', async () => {
    const res = await get('/api/stocks?count=1000');
    expect(res.headers['content-encoding']).toBeUndefined();
    expect(res.headers.vary).toBe('Accept-Encoding');
    expect(list(res)).toHaveLength(1000);
  });

  it('gzips the default list too', async () => {
    const res = await get('/api/stocks', { 'accept-encoding': 'gzip' });
    expect(res.headers['content-encoding']).toBe('gzip');
    expect(list({ body: gunzipSync(res.rawPayload).toString() })).toHaveLength(151);
  });

  it.each([
    ['gzip, deflate, br, zstd', true],
    ['GZIP', true],
    ['gzip;q=0.5', true],
    ['deflate, gzip ; q=1', true],
    ['gzip;q=0', false],
    ['gzip;q=0.0', false],
    ['gzip;q=0.000', false],
    ['br', false],
    ['x-gzip', false],
    ['*', false],
    ['identity', false],
    ['', false],
  ])('Accept-Encoding "%s" gives gzip: %s', (header, expected) => {
    expect(acceptsGzip(header)).toBe(expected);
  });

  it('refuses gzip for a q of 0 over a real request', async () => {
    const res = await get('/api/stocks?count=20', { 'accept-encoding': 'gzip;q=0' });
    expect(res.headers['content-encoding']).toBeUndefined();
    expect(res.headers.etag).toMatch(/^"[0-9a-f]{16}"$/);
  });
});

describe('ETag per list and encoding', () => {
  it('is the SHA-256 prefix of the uncompressed body, plus -gzip for the gzipped one', async () => {
    const plain = await get('/api/stocks?count=1000');
    const gz = await get('/api/stocks?count=1000', { 'accept-encoding': 'gzip' });
    expect(plain.headers.etag).toBe(`"${sha(plain.body)}"`);
    expect(gz.headers.etag).toBe(`"${sha(plain.body)}-gzip"`);
    expect(plain.headers['cache-control']).toBe('no-cache');
    expect(gz.headers['cache-control']).toBe('no-cache');
  });

  it('differs between sizes', async () => {
    const tags = await Promise.all(
      ['151', '1000', '5000', '20000'].map(
        async (n) => (await get(`/api/stocks?count=${n}`)).headers.etag,
      ),
    );
    expect(new Set(tags).size).toBe(4);
  });

  it('answers 304 with no body and the headers of the 200, per encoding', async () => {
    const variants: Record<string, string>[] = [{}, { 'accept-encoding': 'gzip' }];
    for (const headers of variants) {
      const first = await get('/api/stocks?count=5000', headers);
      const res = await get('/api/stocks?count=5000', {
        ...headers,
        'if-none-match': String(first.headers.etag),
      });
      expect(res.statusCode).toBe(304);
      expect(res.body).toBe('');
      expect(res.headers.etag).toBe(first.headers.etag);
      expect(res.headers['cache-control']).toBe('no-cache');
      expect(res.headers.vary).toBe('Accept-Encoding');
      expect(res.headers['content-encoding']).toBeUndefined();
    }
  });

  it('answers 200 for the tag of the other encoding or another size', async () => {
    const plain = await get('/api/stocks?count=5000');
    const gz = await get('/api/stocks?count=5000', { 'accept-encoding': 'gzip' });
    const wrongEncoding = await get('/api/stocks?count=5000', {
      'accept-encoding': 'gzip',
      'if-none-match': String(plain.headers.etag),
    });
    expect(wrongEncoding.statusCode).toBe(200);
    expect(wrongEncoding.headers.etag).toBe(gz.headers.etag);
    const otherEncoding = await get('/api/stocks?count=5000', {
      'if-none-match': String(gz.headers.etag),
    });
    expect(otherEncoding.statusCode).toBe(200);
    const otherSize = await get('/api/stocks?count=1000', {
      'if-none-match': String(plain.headers.etag),
    });
    expect(otherSize.statusCode).toBe(200);
    expect(list(otherSize)).toHaveLength(1000);
    expect(otherSize.headers.etag).not.toBe(plain.headers.etag);
  });

  it('is the same on every server start and differs for another default list', async () => {
    const other = buildApp();
    const again = await other.inject({ method: 'GET', url: '/api/stocks?count=20000' });
    expect(again.headers.etag).toBe((await get('/api/stocks?count=20000')).headers.etag);
    await other.close();
    const five = buildApp({ stockCount: 5000 });
    const bigger = await five.inject({ method: 'GET', url: '/api/stocks' });
    expect(bigger.headers.etag).not.toBe((await get('/api/stocks')).headers.etag);
    await five.close();
  });

  it('keeps answering correctly after more than 8 sizes were asked for', async () => {
    const small = buildApp();
    const first = await small.inject({ method: 'GET', url: '/api/stocks?count=2' });
    for (let n = 3; n <= 14; n++)
      await small.inject({ method: 'GET', url: `/api/stocks?count=${n}` });
    const again = await small.inject({ method: 'GET', url: '/api/stocks?count=2' });
    expect(again.body).toBe(first.body);
    expect(again.headers.etag).toBe(first.headers.etag);
    await small.close();
  });
});

describe('with CORS_ORIGIN', () => {
  const origin = 'https://app.example.com';
  it('varies on Origin and Accept-Encoding, on the 200, the gzip and the 304', async () => {
    const cors = buildApp({ corsOrigin: origin });
    const headers = { origin, 'accept-encoding': 'gzip' };
    const first = await cors.inject({ method: 'GET', url: '/api/stocks?count=20000', headers });
    expect(first.headers['access-control-allow-origin']).toBe(origin);
    expect(first.headers.vary).toBe('Origin, Accept-Encoding');
    const second = await cors.inject({
      method: 'GET',
      url: '/api/stocks?count=20000',
      headers: { ...headers, 'if-none-match': String(first.headers.etag) },
    });
    expect(second.statusCode).toBe(304);
    expect(second.headers['access-control-allow-origin']).toBe(origin);
    expect(second.headers.vary).toBe('Origin, Accept-Encoding');
    const bad = await cors.inject({
      method: 'GET',
      url: '/api/stocks?count=0',
      headers: { origin },
    });
    expect(bad.statusCode).toBe(400);
    expect(bad.headers['access-control-allow-origin']).toBe(origin);
    await cors.close();
  });
});

describe('same stocks as the price socket', () => {
  it('accepts every symbol of the universe, whatever the default list is', async () => {
    const small = buildApp({ stockCount: 20 });
    await small.listen({ port: 0, host: '127.0.0.1' });
    const address = small.server.address();
    const port = typeof address === 'object' && address ? address.port : 0;
    const defaults = await (await fetch(`http://127.0.0.1:${port}/api/stocks`)).json();
    expect((defaults as { stocks: unknown[] }).stocks).toHaveLength(20);
    const all = await (await fetch(`http://127.0.0.1:${port}/api/stocks?count=20000`)).json();
    const symbols = (all as { stocks: Entry[] }).stocks.map((s) => s.symbol);
    const client = await TestClient.connect(`ws://127.0.0.1:${port}/ws?v=1`);
    try {
      await client.waitForType('hello');
      // The last stocks of the universe first, then the first ones.
      client.send({ type: 'subscribe', symbols: symbols.slice(-3) });
      client.send({ type: 'subscribe', symbols: symbols.slice(0, 20) });
      await client.waitForType('snapshot', 2);
      const snapshots = client.ofType('snapshot') as { quotes: { symbol: string }[] }[];
      expect(snapshots[0]?.quotes.map((q) => q.symbol).sort()).toEqual(symbols.slice(-3).sort());
      expect(snapshots[1]?.quotes).toHaveLength(20);
      expect(client.ofType('error')).toHaveLength(0);
    } finally {
      client.close();
      await small.close();
    }
  });
});

describe('market cap and average volume', () => {
  it('every stock of the default list has whole figures above 0, AAPL above 1 trillion', async () => {
    const stocks = list(await get('/api/stocks'));
    expect(stocks).toHaveLength(151);
    for (const s of stocks) {
      expect(Number.isInteger(s.marketCap) && s.marketCap > 0).toBe(true);
      expect(Number.isInteger(s.averageVolume) && s.averageVolume > 0).toBe(true);
    }
    expect(stocks.find((s) => s.symbol === 'AAPL')?.marketCap).toBeGreaterThan(1_000_000_000_000);
  });

  it('the first 151 stocks have the same figures in count=151 and count=20000', async () => {
    const small = list(await get('/api/stocks?count=151'));
    const big = list(await get('/api/stocks?count=20000')).slice(0, 151);
    expect(big.map(entryOf)).toEqual(small.map(entryOf));
  });

  it('the figures are part of the body: tag, gzip and 304 follow them', async () => {
    const plain = await get('/api/stocks?count=20');
    expect(plain.headers.etag).toBe(`"${sha(plain.body)}"`);
    const zipped = await get('/api/stocks?count=20', { 'accept-encoding': 'gzip' });
    expect(zipped.headers['content-encoding']).toBe('gzip');
    expect(gunzipSync(zipped.rawPayload).toString()).toBe(plain.body);
    expect(plain.body).toContain('"marketCap"');
    const again = await get('/api/stocks?count=20', {
      'if-none-match': String(plain.headers.etag),
    });
    expect(again.statusCode).toBe(304);
  });
});
