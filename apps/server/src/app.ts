import Fastify, { type FastifyInstance } from 'fastify';
import { Simulator, type SimulatorOptions } from './market/simulator.ts';
import {
  buildUniverse,
  DEFAULT_STOCK_COUNT,
  type Stock,
  UNIVERSE_SIZE,
} from './market/universe.ts';
import { frameworkError, registerRest } from './rest/routes.ts';
import { registerPriceSocket } from './socket/route.ts';

export interface AppOptions {
  /** The stocks the server simulates and the socket accepts. Default: the 20,000-stock universe. */
  universe?: readonly Stock[];
  /** Size of the list `GET /api/stocks` answers without `count`. Default: 151, or the whole universe if smaller. */
  stockCount?: number;
  simulator?: SimulatorOptions;
  heartbeatMs?: number;
  /** The one origin allowed to read `/api` responses (already checked). Default: none. */
  corsOrigin?: string;
  /** Where `GET /api/stocks` reads the universe it slices lists from. Default: the universe. For tests. */
  catalog?: () => readonly Pick<
    Stock,
    'symbol' | 'name' | 'sector' | 'marketCap' | 'averageVolume'
  >[];
}

export function buildApp(options: AppOptions = {}): FastifyInstance {
  const app = Fastify({
    logger: false,
    // A symbol of any plausible length reaches the history handler, which answers 404 for it.
    routerOptions: { maxParamLength: 1_000 },
    frameworkErrors: (error, request, reply) =>
      frameworkError(error, request, reply, options.corsOrigin),
  });
  const universe = options.universe ?? buildUniverse(UNIVERSE_SIZE);
  const simulator = new Simulator(universe, options.simulator);

  app.get('/health', async () => ({ status: 'ok' as const }));
  registerRest(app, {
    catalog: options.catalog ?? (() => universe),
    defaultCount: options.stockCount ?? Math.min(universe.length, DEFAULT_STOCK_COUNT),
    corsOrigin: options.corsOrigin,
    prices: {
      price: (symbol) => {
        const index = simulator.indexOf(symbol);
        return index === undefined ? undefined : simulator.quote(index).price;
      },
      now: options.simulator?.now ?? Date.now,
    },
  });
  app.register(registerPriceSocket, { simulator, heartbeatMs: options.heartbeatMs });

  // Prices move for as long as the app runs, with or without clients.
  app.addHook('onReady', async () => simulator.start());
  app.addHook('onClose', async () => simulator.stop());

  return app;
}
