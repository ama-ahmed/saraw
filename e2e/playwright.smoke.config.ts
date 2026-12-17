import { defineConfig, devices } from '@playwright/test';

// The separate-deploy smoke test. It runs the built server (`node apps/server/dist/index.js`,
// started and stopped by the specs on 8280) and the built web app (`VITE_API_URL` set to that
// server, written to `test-results/smoke-web`), served as plain static files from two origins,
// 5280 and 5281, with no proxy. It never uses the ports of `pnpm e2e` (8180, 8181, 5180, 5181)
// or the developer's (8080, 5173), and it never touches `apps/web/dist`.
const HOST = '127.0.0.1';
const root = new URL('..', import.meta.url).pathname;

const staticServer = (port: number) => ({
  command: `node e2e/smoke/static-server.mjs test-results/smoke-web ${port} ${HOST}`,
  cwd: root,
  port,
  reuseExistingServer: false,
  timeout: 30_000,
  stdout: 'ignore' as const,
  stderr: 'pipe' as const,
});

export default defineConfig({
  testDir: './smoke',
  outputDir: '../test-results/smoke-artifacts',
  globalSetup: './smoke/global-setup.ts',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  forbidOnly: !!process.env.CI,
  reporter: [['list']],
  use: { trace: 'retain-on-failure' },
  webServer: [staticServer(5280), staticServer(5281)],
  projects: [
    {
      name: 'smoke',
      testMatch: /\.spec\.ts$/,
      use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 800 } },
    },
  ],
});
