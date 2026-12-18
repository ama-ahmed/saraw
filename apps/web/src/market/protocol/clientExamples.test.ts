import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeSocket } from '../fakeSocket.ts';
import { MarketSocket } from '../marketSocket.ts';

const dir = new URL('../../../../../docs/api/examples/socket/client/', import.meta.url);
const example = (name: string): Record<string, unknown> =>
  JSON.parse(readFileSync(new URL(`${name}.json`, dir), 'utf8'));

/**
 * Fields docs/api/socket.md documents as `integer`, by message and field. Any other number
 * would be `number`: it may hold a whole value.
 */
const INTEGER_FIELDS: Record<string, readonly string[]> = {
  subscribe: [],
  unsubscribe: [],
  config: ['tickRate', 'rowsPerTick', 'breadth', 'rankCount', 'summary'],
};

function kind(value: unknown, integer = false): string {
  if (Array.isArray(value)) {
    return `array<${[...new Set(value.map((v) => kind(v)))].sort().join('|')}>`;
  }
  if (typeof value === 'number' && integer) return Number.isInteger(value) ? 'integer' : 'float';
  return value === null ? 'null' : typeof value;
}

/** Problems found when `sent` does not have the same fields and types as `expected`. */
function shapeProblems(sent: Record<string, unknown>, expected: Record<string, unknown>) {
  const integers = INTEGER_FIELDS[String(expected.type)] ?? [];
  const problems: string[] = [];
  for (const key of Object.keys(expected)) {
    const isInteger = integers.includes(key);
    if (!(key in sent)) problems.push(`missing field "${key}"`);
    else if (kind(sent[key], isInteger) !== kind(expected[key], isInteger))
      problems.push(
        `field "${key}" is ${kind(sent[key], isInteger)}, expected ${kind(expected[key], isInteger)}`,
      );
  }
  for (const key of Object.keys(sent)) {
    if (!(key in expected)) problems.push(`unexpected field "${key}"`);
  }
  if (sent.type !== expected.type) problems.push('type differs');
  return problems;
}

const sockets: MarketSocket[] = [];
afterEach(() => {
  for (const socket of sockets.splice(0)) socket.dispose();
});

function drive() {
  FakeSocket.reset();
  const socket = new MarketSocket({
    url: 'ws://test/ws?v=1',
    createSocket: (url) => new FakeSocket(url),
    onQuotes: () => {},
    random: () => 1,
    network: { isOnline: () => true, subscribe: () => () => {} },
    logger: { warn: () => {} },
    dev: false,
  });
  sockets.push(socket);
  socket.start();
  const fake = FakeSocket.last;
  fake.hello();
  return { socket, fake };
}

async function capture() {
  const { socket, fake } = drive();
  socket.retain('AAPL');
  socket.retain('MSFT');
  await Promise.resolve();
  socket.release('MSFT');
  await Promise.resolve();
  socket.setTickRate(30);
  socket.setBreadth(1000);
  socket.setRankBy('changePercent');
  socket.setRankCount(151);
  await Promise.resolve();
  const byType = (type: string) => fake.sent.findLast((m) => m.type === type);
  return {
    subscribe: byType('subscribe'),
    unsubscribe: byType('unsubscribe'),
    config: byType('config'),
  };
}

beforeEach(() => {
  vi.useRealTimers();
});

describe('what MarketSocket really sends matches docs/api/examples/socket/client', () => {
  // The web app always sends all six settings, so its `config` is compared with
  // config-summary.json; config.json (tick rate only) and config-stream.json (no rank settings)
  // are what clients sent before them.
  const EXAMPLE_FILE = {
    subscribe: 'subscribe',
    unsubscribe: 'unsubscribe',
    config: 'config-summary',
  };
  for (const name of ['subscribe', 'unsubscribe', 'config'] as const) {
    it(`${name} has the same fields and types as ${EXAMPLE_FILE[name]}.json`, async () => {
      const sent = (await capture())[name];
      if (!sent) throw new Error(`no ${name} frame was sent`);
      expect(shapeProblems(sent, example(EXAMPLE_FILE[name]))).toEqual([]);
    });
  }

  it('config always carries tickRate, the field an older server requires', async () => {
    const sent = (await capture()).config;
    if (!sent) throw new Error('no config frame was sent');
    for (const key of Object.keys(example('config'))) expect(sent).toHaveProperty(key);
  });

  it('config carries every field of config-stream.json too, with the same types', async () => {
    const sent = (await capture()).config;
    if (!sent) throw new Error('no config frame was sent');
    const stream = example('config-stream');
    const problems = shapeProblems(sent, stream).filter((p) => !p.startsWith('unexpected'));
    expect(problems).toEqual([]);
  });

  it('carries the expected values for the driven calls', async () => {
    const sent = await capture();
    expect(sent.subscribe?.symbols).toEqual(['AAPL', 'MSFT']);
    expect(sent.unsubscribe?.symbols).toEqual(['MSFT']);
    expect(sent.config).toMatchObject({
      tickRate: 30,
      breadth: 1000,
      paused: false,
      rankBy: 'changePercent',
      rankCount: 151,
    });
  });
});

describe('the shape check fails for a changed copy of an example', () => {
  for (const name of ['subscribe', 'unsubscribe', 'config'] as const) {
    const field = name === 'config' ? 'tickRate' : 'symbols';
    it(`${name}: renamed field`, async () => {
      const sent = (await capture())[name];
      if (!sent) throw new Error(`no ${name} frame was sent`);
      const copy = structuredClone(example(name === 'config' ? 'config-summary' : name));
      copy[`${field}Renamed`] = copy[field];
      delete copy[field];
      const problems = shapeProblems(sent, copy);
      expect(problems).toContain(`missing field "${field}Renamed"`);
      expect(problems).toContain(`unexpected field "${field}"`);
    });
    it(`${name}: retyped field`, async () => {
      const sent = (await capture())[name];
      if (!sent) throw new Error(`no ${name} frame was sent`);
      const copy = structuredClone(example(name === 'config' ? 'config-summary' : name));
      copy[field] = name === 'config' ? '30' : 'AAPL';
      expect(shapeProblems(sent, copy)).not.toEqual([]);
    });
  }
});

describe('integers and numbers are told apart by the documented type', () => {
  it('a documented integer field holding 1.5 in a scratch copy fails the check', async () => {
    const sent = (await capture()).config;
    if (!sent) throw new Error('no config frame was sent');
    const copy = { ...example('config-summary'), tickRate: 1.5 };
    expect(shapeProblems(sent, copy)).toEqual(['field "tickRate" is integer, expected float']);
  });

  it('a whole number in a documented number field passes', () => {
    const sent = { type: 'config', price: 412 };
    const expected = { type: 'config', price: 412.1 };
    expect(shapeProblems(sent, expected)).toEqual([]);
  });
});
