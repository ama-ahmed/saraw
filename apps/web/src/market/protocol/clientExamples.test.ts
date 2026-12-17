import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeSocket } from '../fakeSocket.ts';
import { MarketSocket } from '../marketSocket.ts';

const dir = new URL('../../../../../docs/api/examples/socket/client/', import.meta.url);
const example = (name: string): Record<string, unknown> =>
  JSON.parse(readFileSync(new URL(`${name}.json`, dir), 'utf8'));

function kind(value: unknown): string {
  if (Array.isArray(value)) {
    return `array<${[...new Set(value.map(kind))].sort().join('|')}>`;
  }
  return value === null ? 'null' : typeof value;
}

/** Problems found when `sent` does not have the same fields and types as `expected`. */
function shapeProblems(sent: Record<string, unknown>, expected: Record<string, unknown>) {
  const problems: string[] = [];
  for (const key of Object.keys(expected)) {
    if (!(key in sent)) problems.push(`missing field "${key}"`);
    else if (kind(sent[key]) !== kind(expected[key]))
      problems.push(`field "${key}" is ${kind(sent[key])}, expected ${kind(expected[key])}`);
  }
  for (const key of Object.keys(sent)) {
    if (!(key in expected)) problems.push(`unexpected field "${key}"`);
  }
  if (sent.type !== expected.type) problems.push('type differs');
  return problems;
}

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
  const byType = (type: string) => fake.sent.find((m) => m.type === type);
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
  for (const name of ['subscribe', 'unsubscribe', 'config'] as const) {
    it(`${name} has the same fields and types as ${name}.json`, async () => {
      const sent = (await capture())[name];
      if (!sent) throw new Error(`no ${name} frame was sent`);
      expect(shapeProblems(sent, example(name))).toEqual([]);
    });
  }

  it('carries the expected values for the driven calls', async () => {
    const sent = await capture();
    expect(sent.subscribe?.symbols).toEqual(['AAPL', 'MSFT']);
    expect(sent.unsubscribe?.symbols).toEqual(['MSFT']);
    expect(sent.config?.tickRate).toBe(30);
  });
});

describe('the shape check fails for a changed copy of an example', () => {
  for (const name of ['subscribe', 'unsubscribe', 'config'] as const) {
    const field = name === 'config' ? 'tickRate' : 'symbols';
    it(`${name}: renamed field`, async () => {
      const sent = (await capture())[name];
      if (!sent) throw new Error(`no ${name} frame was sent`);
      const copy = structuredClone(example(name));
      copy[`${field}Renamed`] = copy[field];
      delete copy[field];
      const problems = shapeProblems(sent, copy);
      expect(problems).toContain(`missing field "${field}Renamed"`);
      expect(problems).toContain(`unexpected field "${field}"`);
    });
    it(`${name}: retyped field`, async () => {
      const sent = (await capture())[name];
      if (!sent) throw new Error(`no ${name} frame was sent`);
      const copy = structuredClone(example(name));
      copy[field] = name === 'config' ? '30' : 'AAPL';
      expect(shapeProblems(sent, copy)).not.toEqual([]);
    });
  }
});
