import { defineConfig, devices } from '@playwright/test';

// The tests run their own copies of both apps on their own ports, so they never touch the
// servers a developer runs on 8080 and 5173. `reuseExistingServer: false` and `--strictPort`
// make a busy port fail loudly instead of testing someone else's server. Vite 8 refuses a
// second dev server that shares a cache directory (its lock is `cacheDir/lock`), and a
// developer's `pnpm dev` on 5173 holds the default one, so the 5180 server gets its own
// through `DEV_CACHE_DIR` (relative to `apps/web`).
const HOST = '127.0.0.1';
const root = new URL('..', import.meta.url).pathname;

// The server runs from source (`tsx`), so these tests need no server build; the build is tested
// by `pnpm e2e:smoke`.
const api = (port: number, extra = '') =>
  `PORT=${port} HOST=${HOST} ${extra} pnpm --filter @app/server exec tsx src/index.ts`.replace(
    /\s+/g,
    ' ',
  );
const dev = (apiPort: number, port: number) =>
  `DEV_CACHE_DIR=node_modules/.vite-e2e API_PROXY_TARGET=http://${HOST}:${apiPort} pnpm --filter @app/web exec vite --host ${HOST} --port ${port} --strictPort`;
const preview = (apiPort: number, port: number) =>
  `pnpm --filter @app/web build && API_PROXY_TARGET=http://${HOST}:${apiPort} pnpm --filter @app/web exec vite preview --host ${HOST} --port ${port} --strictPort`;

const server = (command: string, url: string, timeout = 60_000) => ({
  command,
  cwd: root,
  url,
  reuseExistingServer: false,
  timeout,
  stdout: 'ignore' as const,
  stderr: 'pipe' as const,
});

export default defineConfig({
  testDir: '.',
  outputDir: '../test-results/artifacts',
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  reporter: [['list']],
  use: { trace: 'retain-on-failure' },
  webServer: [
    server(api(8180), `http://${HOST}:8180/health`),
    server(api(8181, 'STOCK_COUNT=5000'), `http://${HOST}:8181/health`),
    server(dev(8180, 5180), `http://${HOST}:5180/`),
    server(preview(8181, 5181), `http://${HOST}:5181/`, 180_000),
  ],
  projects: [
    {
      name: 'e2e',
      testMatch: /\/e2e\/[^/]+\.spec\.ts$/,
      use: {
        ...devices['Desktop Chrome'],
        baseURL: `http://${HOST}:5180`,
        viewport: { width: 1280, height: 800 },
      },
    },
    {
      name: 'ui',
      testMatch: /\/e2e\/ui\/.*\.spec\.ts$/,
      grep: /@ui/,
      use: { ...devices['Desktop Chrome'], baseURL: `http://${HOST}:5180` },
    },
    {
      name: 'perf',
      testMatch: /\/e2e\/perf\/.*\.spec\.ts$/,
      grep: /@perf/,
      workers: 1,
      retries: 0,
      use: {
        ...devices['Desktop Chrome'],
        baseURL: `http://${HOST}:5181`,
        viewport: { width: 1280, height: 800 },
      },
    },
  ],
});
