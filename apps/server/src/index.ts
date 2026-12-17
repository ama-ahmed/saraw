import { buildApp } from './app.ts';
import { buildUniverse, parseStockCount } from './market/universe.ts';
import { parseCorsOrigin } from './rest/cors.ts';

const port = Number(process.env.PORT ?? 8080);
const host = process.env.HOST ?? '127.0.0.1';

let universe: ReturnType<typeof buildUniverse>;
let corsOrigin: string | undefined;
try {
  corsOrigin = parseCorsOrigin(process.env.CORS_ORIGIN);
  universe = buildUniverse(parseStockCount(process.env.STOCK_COUNT));
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
}

const app = buildApp({ universe, corsOrigin });

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => {
    app.close().then(
      () => process.exit(0),
      (error: unknown) => {
        console.error(error);
        process.exit(1);
      },
    );
  });
}

app.listen({ port, host }).then(
  (address) => console.log(`server listening on ${address} with ${universe.length} stocks`),
  (error: unknown) => {
    console.error(error);
    process.exit(1);
  },
);
