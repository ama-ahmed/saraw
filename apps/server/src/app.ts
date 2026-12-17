import Fastify, { type FastifyInstance } from 'fastify';
import { Simulator, type SimulatorOptions } from './market/simulator.ts';
import { buildUniverse, type Stock } from './market/universe.ts';
import { registerPriceSocket } from './socket/route.ts';

export interface AppOptions {
  /** Stocks of the universe. Default: the real default universe. */
  universe?: readonly Stock[];
  simulator?: SimulatorOptions;
  heartbeatMs?: number;
}

export function buildApp(options: AppOptions = {}): FastifyInstance {
  const app = Fastify({ logger: false });
  const simulator = new Simulator(options.universe ?? buildUniverse(), options.simulator);

  app.get('/health', async () => ({ status: 'ok' as const }));
  app.register(registerPriceSocket, { simulator, heartbeatMs: options.heartbeatMs });

  // Prices move for as long as the app runs, with or without clients.
  app.addHook('onReady', async () => simulator.start());
  app.addHook('onClose', async () => simulator.stop());

  return app;
}
