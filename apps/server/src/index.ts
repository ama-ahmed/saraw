import { buildApp } from './app.ts';
import { readSettings } from './config.ts';
import { createShutdown } from './shutdown.ts';

const result = readSettings(process.env);
if (!result.ok) {
  console.error(['Invalid server settings:', ...result.problems.map((p) => `  ${p}`)].join('\n'));
  process.exit(1);
}
const { port, host, corsOrigin, universe, stockCount } = result.settings;

const app = buildApp({ universe, stockCount, corsOrigin });

const shutdown = createShutdown({
  close: () => app.close(),
  exit: (code) => process.exit(code),
  log: (line) => console.log(line),
});
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => shutdown(signal));
}

app.listen({ port, host }).then(
  (address) =>
    console.log(
      `server listening on ${address} with ${universe.length} stocks (default list ${stockCount})`,
    ),
  (error: unknown) => {
    const reason = error instanceof Error ? error.message : String(error);
    console.error(`Cannot listen on ${host}:${port}: ${reason}`);
    process.exit(1);
  },
);
