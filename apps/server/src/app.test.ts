import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildApp } from './app.ts';
import { buildUniverse } from './market/universe.ts';
import { sleep, TestClient } from './socket/test-client.ts';

// The contract's examples (docs/api/examples) are the expected output.
function example(name: string): unknown {
  const url = new URL(`../../../docs/api/examples/${name}`, import.meta.url);
  return JSON.parse(readFileSync(url, 'utf8'));
}

describe('GET /health', () => {
  it('answers exactly as documented in the contract', async () => {
    const app = buildApp();
    const response = await app.inject({ method: 'GET', url: '/health' });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual(example('rest/get-health.json'));
  });
});

describe('price simulation lifetime', () => {
  afterEach(() => vi.useRealTimers());
  it('starts with the app, with no client connected, and stops with it', async () => {
    vi.useFakeTimers();
    const app = buildApp();
    const idle = vi.getTimerCount();
    await app.ready();
    expect(vi.getTimerCount()).toBeGreaterThan(idle);
    await app.close();
    expect(vi.getTimerCount()).toBe(idle);
  });

  it('prices have moved by the time the first client connects', async () => {
    const universe = buildUniverse(20);
    // random() = 0.9 always pushes up, so every step moves each price the same way.
    const app = buildApp({ universe, simulator: { random: () => 0.9, stepMs: 5, moveShare: 1 } });
    await app.listen({ port: 0, host: '127.0.0.1' });
    const address = app.server.address();
    const port = typeof address === 'object' && address ? address.port : 0;
    // No client yet: let the simulation run alone.
    await sleep(150); // time passing is the point: there is nothing to poll without a client
    const client = await TestClient.connect(`ws://127.0.0.1:${port}/ws?v=1`);
    try {
      client.send({ type: 'subscribe', symbols: universe.map((s) => s.symbol) });
      await client.waitForType('snapshot');
      const quotes = client.ofType('snapshot')[0]?.quotes as Array<{
        symbol: string;
        price: number;
      }>;
      expect(quotes).toHaveLength(universe.length);
      const moved = quotes.filter(
        (q) => q.price !== universe.find((s) => s.symbol === q.symbol)?.referencePrice,
      );
      expect(moved.length).toBeGreaterThan(universe.length / 2);
    } finally {
      client.close();
      await app.close();
    }
  });
});
