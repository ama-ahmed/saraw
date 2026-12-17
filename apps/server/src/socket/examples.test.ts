import { readFileSync } from 'node:fs';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../app.ts';
import { type Json, TestClient } from './test-client.ts';

function example(name: string): unknown {
  const url = new URL(`../../../../docs/api/examples/socket/server/${name}.json`, import.meta.url);
  return JSON.parse(readFileSync(url, 'utf8'));
}

/** Field names and value types of a JSON value (arrays by their first item). */
export function shapeOf(value: unknown): unknown {
  if (value === null) return 'null';
  if (Array.isArray(value)) return value.length === 0 ? [] : [shapeOf(value[0])];
  if (typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value as Json)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([k, v]) => [k, shapeOf(v)]),
    );
  }
  return typeof value;
}

let app: FastifyInstance;
let client: TestClient;

beforeAll(async () => {
  app = buildApp({ heartbeatMs: 50 });
  await app.listen({ port: 0, host: '127.0.0.1' });
  const address = app.server.address();
  const port = typeof address === 'object' && address ? address.port : 0;
  client = await TestClient.connect(`ws://127.0.0.1:${port}/ws?v=1`);
  await client.waitForType('hello');
  client.send({ type: 'subscribe', symbols: ['AAPL', 'MSFT', 'NOPE'] });
  await client.waitForType('error');
  await client.waitForType('quotes');
  await client.waitForType('heartbeat');
});
afterAll(async () => {
  client.close();
  await app.close();
});

describe('server output matches docs/api/examples/socket/server', () => {
  for (const type of ['hello', 'snapshot', 'quotes', 'heartbeat', 'error']) {
    it(`${type} has the same fields and types as its example`, () => {
      const real = client.ofType(type)[0];
      expect(real).toBeDefined();
      expect(shapeOf(real)).toEqual(shapeOf(example(type)));
    });
  }
  it('hello has the same fixed values', () => {
    expect(client.ofType('hello')[0]).toEqual({ ...(example('hello') as Json), heartbeatMs: 50 });
  });
  it('the comparison catches a renamed field', () => {
    const renamed: Json = { ...(example('heartbeat') as Json), time: 1 };
    delete renamed.ts;
    expect(shapeOf(renamed)).not.toEqual(shapeOf(example('heartbeat')));
    const quotes = structuredClone(example('quotes')) as { quotes: Array<Json> };
    const first = quotes.quotes[0] as Json;
    first.pct = first.changePercent;
    delete first.changePercent;
    expect(shapeOf(quotes)).not.toEqual(shapeOf(example('quotes')));
  });
});

describe('the example checks fail when an example and the code disagree', () => {
  const types = ['hello', 'snapshot', 'quotes', 'heartbeat', 'error'];
  const firstField = (value: Json) => Object.keys(value)[0] as string;

  for (const type of types) {
    it(`${type}: a renamed or retyped field in a copy of the example changes the shape`, () => {
      const original = example(type) as Json;
      const baseline = shapeOf(original);

      const renamed = structuredClone(original);
      const key = Object.keys(renamed).find((k) => k !== 'type') ?? firstField(renamed);
      renamed[`${key}_renamed`] = renamed[key];
      delete renamed[key];
      expect(shapeOf(renamed)).not.toEqual(baseline);

      const retyped = structuredClone(original);
      retyped[key] = typeof retyped[key] === 'string' ? 1 : 'text';
      expect(shapeOf(retyped)).not.toEqual(baseline);

      // the untouched copy still matches, so the difference above comes from the edit only
      expect(shapeOf(structuredClone(original))).toEqual(baseline);
    });
  }

  it('a retyped field inside a quote is caught too', () => {
    const quotes = structuredClone(example('quotes')) as { quotes: Array<Json> };
    (quotes.quotes[0] as Json).price = String((quotes.quotes[0] as Json).price);
    expect(shapeOf(quotes)).not.toEqual(shapeOf(example('quotes')));
  });
});
