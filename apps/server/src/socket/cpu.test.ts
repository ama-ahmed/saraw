import { describe, expect, it } from 'vitest';
import { buildApp } from '../app.ts';
import { buildUniverse } from '../market/universe.ts';
import { sleep, TestClient } from './test-client.ts';

const STOCKS = 5000;
const SUBSCRIBED = 1000;
const TICK_RATE = 60;
const RUN_MS = 3000;
const LIMIT = 0.5; // of one core

// Design decision 15. The client's JSON parsing runs in this same process, so the number is an
// upper bound for the server alone.
describe('server CPU at stress size', () => {
  it(`uses under ${LIMIT * 100} % of one core with ${STOCKS} stocks, ${SUBSCRIBED} subscriptions, ${TICK_RATE} ticks/s`, async () => {
    const universe = buildUniverse(STOCKS);
    const app = buildApp({ universe });
    await app.listen({ port: 0, host: '127.0.0.1' });
    const address = app.server.address();
    const port = typeof address === 'object' && address ? address.port : 0;
    const client = await TestClient.connect(`ws://127.0.0.1:${port}/ws?v=1`);
    try {
      await client.waitForType('hello');
      client.send({ type: 'config', tickRate: TICK_RATE });
      client.send({
        type: 'subscribe',
        symbols: universe.slice(0, SUBSCRIBED).map((s) => s.symbol),
      });
      await client.waitForType('snapshot');

      const cpuBefore = process.cpuUsage();
      const messagesBefore = client.ofType('quotes').length;
      const started = performance.now();
      await sleep(RUN_MS);
      const elapsedMs = performance.now() - started;
      const cpu = process.cpuUsage(cpuBefore);
      const messages = client.ofType('quotes').length - messagesBefore;

      const cores = (cpu.user + cpu.system) / 1000 / elapsedMs;
      console.log(
        `server CPU: ${(cores * 100).toFixed(1)} % of one core over ${(elapsedMs / 1000).toFixed(2)} s ` +
          `(${(messages / (elapsedMs / 1000)).toFixed(0)} quotes messages/s received)`,
      );
      // The run really was at the stress rate, so a idle server cannot pass trivially.
      expect(messages / (elapsedMs / 1000)).toBeGreaterThan(30);
      expect(cores).toBeLessThan(LIMIT);
    } finally {
      client.close();
      await app.close();
    }
  }, 20_000);
});
