import { readFileSync } from 'node:fs';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../app.ts';
import { BreadthMessage, RankMessage, SummaryMessage } from '../protocol/index.ts';
import { type Json, TestClient } from './test-client.ts';

function example(name: string): unknown {
  const url = new URL(`../../../../docs/api/examples/socket/server/${name}.json`, import.meta.url);
  return JSON.parse(readFileSync(url, 'utf8'));
}

/**
 * Fields docs/api/socket.md documents as `integer`, by path (`[]` is an array item). Every
 * other number is documented as `number`: it may hold a whole value such as `412`.
 */
const INTEGER_FIELDS: Record<string, readonly string[]> = {
  hello: ['.version', '.tickRate', '.heartbeatMs'],
  snapshot: ['.quotes[].ts', '.quotes[].volume'],
  quotes: ['.seq', '.quotes[].ts', '.quotes[].volume'],
  heartbeat: ['.ts'],
  breadth: ['.count', '.advancing', '.declining', '.unchanged', '.ts'],
  rank: ['.count', '.ts'],
  summary: [
    '.count',
    '.ts',
    '.sectors[].count',
    '.sectors[].advancing',
    '.sectors[].declining',
    '.mostActive[].volume',
    '.mostActive[].averageVolume',
  ],
  error: [],
};

/**
 * Field names and value types of a JSON value (arrays by their first item). Numbers are told
 * apart by the type the document gives the field, not by the example's literal.
 */
export function shapeOf(value: unknown, integers: readonly string[] = [], path = ''): unknown {
  if (value === null) return 'null';
  if (Array.isArray(value)) {
    return value.length === 0 ? [] : [shapeOf(value[0], integers, `${path}[]`)];
  }
  if (typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value as Json)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([k, v]) => [k, shapeOf(v, integers, `${path}.${k}`)]),
    );
  }
  if (typeof value === 'number') {
    if (!integers.includes(path)) return 'number';
    return Number.isInteger(value) ? 'integer' : 'float';
  }
  return typeof value;
}

const shapeFor = (type: string, value: unknown) => shapeOf(value, INTEGER_FIELDS[type] ?? []);

let app: FastifyInstance;
let client: TestClient;

beforeAll(async () => {
  app = buildApp({ heartbeatMs: 50 });
  await app.listen({ port: 0, host: '127.0.0.1' });
  const address = app.server.address();
  const port = typeof address === 'object' && address ? address.port : 0;
  client = await TestClient.connect(`ws://127.0.0.1:${port}/ws?v=1`);
  await client.waitForType('hello');
  client.send({
    type: 'config',
    tickRate: 10,
    breadth: 1000,
    rankBy: 'price',
    rankCount: 1000,
    summary: 1000,
  });
  client.send({ type: 'subscribe', symbols: ['AAPL', 'MSFT', 'NOPE'] });
  await client.waitForType('error');
  await client.waitForType('breadth');
  await client.waitForType('rank');
  await client.waitForType('summary');
  await client.waitForType('quotes');
  await client.waitForType('heartbeat');
});
afterAll(async () => {
  client.close();
  await app.close();
});

describe('server output matches docs/api/examples/socket/server', () => {
  for (const type of [
    'hello',
    'snapshot',
    'quotes',
    'heartbeat',
    'breadth',
    'rank',
    'summary',
    'error',
  ]) {
    it(`${type} has the same fields and types as its example`, () => {
      const real = client.ofType(type)[0];
      expect(real).toBeDefined();
      expect(shapeFor(type, real)).toEqual(shapeFor(type, example(type)));
    });
  }
  it('breadth parses with the same schema as its example and adds up to count', () => {
    const real = BreadthMessage.parse(client.ofType('breadth')[0]);
    expect(BreadthMessage.safeParse(example('breadth')).success).toBe(true);
    expect(real.count).toBe(1000);
    expect(real.advancing + real.declining + real.unchanged).toBe(real.count);
    expect(Object.keys(client.ofType('breadth')[0] as Json).sort()).toEqual(
      Object.keys(example('breadth') as Json).sort(),
    );
  });
  it('rank parses with the same schema as its example and holds count stocks once each', () => {
    const real = RankMessage.parse(client.ofType('rank')[0]);
    expect(RankMessage.safeParse(example('rank')).success).toBe(true);
    expect(real.by).toBe('price');
    expect(real.count).toBe(1000);
    expect(new Set(real.symbols).size).toBe(1000);
    expect(Object.keys(client.ofType('rank')[0] as Json).sort()).toEqual(
      Object.keys(example('rank') as Json).sort(),
    );
  });
  it('summary parses with the same schema as its example and covers count stocks', () => {
    const real = SummaryMessage.parse(client.ofType('summary')[0]);
    expect(SummaryMessage.safeParse(example('summary')).success).toBe(true);
    expect(real.count).toBe(1000);
    expect(real.sectors.reduce((sum, s) => sum + s.count, 0)).toBe(1000);
    expect(real.mostActive).toHaveLength(5);
    expect(Object.keys(client.ofType('summary')[0] as Json).sort()).toEqual(
      Object.keys(example('summary') as Json).sort(),
    );
  });
  it('snapshot quotes carry spark and quotes do not', () => {
    const snapshot = client.ofType('snapshot')[0] as { quotes: Array<Json> };
    for (const q of snapshot.quotes) expect((q.spark as number[]).length).toBe(32);
    const quotes = client.ofType('quotes')[0] as { quotes: Array<Json> };
    for (const q of quotes.quotes) expect(q.spark).toBeUndefined();
  });
  it('hello has the same fixed values', () => {
    expect(client.ofType('hello')[0]).toEqual({ ...(example('hello') as Json), heartbeatMs: 50 });
  });
  it('the comparison catches a renamed field', () => {
    const renamed: Json = { ...(example('heartbeat') as Json), time: 1 };
    delete renamed.ts;
    expect(shapeFor('heartbeat', renamed)).not.toEqual(shapeFor('heartbeat', example('heartbeat')));
    const quotes = structuredClone(example('quotes')) as { quotes: Array<Json> };
    const first = quotes.quotes[0] as Json;
    first.pct = first.changePercent;
    delete first.changePercent;
    expect(shapeFor('quotes', quotes)).not.toEqual(shapeFor('quotes', example('quotes')));
  });
});

describe('the example checks fail when an example and the code disagree', () => {
  const types = ['hello', 'snapshot', 'quotes', 'heartbeat', 'breadth', 'rank', 'summary', 'error'];
  const firstField = (value: Json) => Object.keys(value)[0] as string;

  for (const type of types) {
    it(`${type}: a renamed or retyped field in a copy of the example changes the shape`, () => {
      const original = example(type) as Json;
      const baseline = shapeFor(type, original);

      const renamed = structuredClone(original);
      const key = Object.keys(renamed).find((k) => k !== 'type') ?? firstField(renamed);
      renamed[`${key}_renamed`] = renamed[key];
      delete renamed[key];
      expect(shapeFor(type, renamed)).not.toEqual(baseline);

      const retyped = structuredClone(original);
      retyped[key] = typeof retyped[key] === 'string' ? 1 : 'text';
      expect(shapeFor(type, retyped)).not.toEqual(baseline);

      // the untouched copy still matches, so the difference above comes from the edit only
      expect(shapeFor(type, structuredClone(original))).toEqual(baseline);
    });
  }

  it('a retyped field inside a quote is caught too', () => {
    const quotes = structuredClone(example('quotes')) as { quotes: Array<Json> };
    (quotes.quotes[0] as Json).price = String((quotes.quotes[0] as Json).price);
    expect(shapeFor('quotes', quotes)).not.toEqual(shapeFor('quotes', example('quotes')));
  });
});

describe('integers and numbers are told apart by the documented type', () => {
  it('a documented integer field holding 1.5 in a scratch copy fails the check', () => {
    const hello = { ...(example('hello') as Json), tickRate: 1.5 };
    expect(shapeFor('hello', hello)).not.toEqual(shapeFor('hello', example('hello')));
    const quotes = structuredClone(example('quotes')) as { seq: number; quotes: Array<Json> };
    quotes.seq = 1.5;
    expect(shapeFor('quotes', quotes)).not.toEqual(shapeFor('quotes', example('quotes')));
    const quotesTs = structuredClone(example('quotes')) as { quotes: Array<Json> };
    (quotesTs.quotes[0] as Json).ts = 1.5;
    expect(shapeFor('quotes', quotesTs)).not.toEqual(shapeFor('quotes', example('quotes')));
  });

  it('a whole number in a documented number field passes', () => {
    const snapshot = structuredClone(example('snapshot')) as { quotes: Array<Json> };
    (snapshot.quotes[1] as Json).price = 412;
    (snapshot.quotes[1] as Json).change = -3;
    expect(shapeFor('snapshot', snapshot)).toEqual(shapeFor('snapshot', example('snapshot')));
  });
});
