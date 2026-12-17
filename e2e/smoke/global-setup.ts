import { execFileSync } from 'node:child_process';
import { rmSync } from 'node:fs';

// Builds what the smoke specs run: the server (to `apps/server/dist`) and the web app, with
// `VITE_API_URL` pointing at the smoke server, into `test-results/smoke-web`. The web build
// goes to its own folder, so the `apps/web/dist` that `pnpm e2e:perf` reads is never touched.
const root = new URL('../../', import.meta.url).pathname;
export const SMOKE_API = 'http://127.0.0.1:8280';
const OUT = new URL('test-results/smoke-web/', new URL('../../', import.meta.url)).pathname;

export default function globalSetup(): void {
  const run = (args: string[], env: NodeJS.ProcessEnv = {}) =>
    execFileSync('pnpm', args, {
      cwd: root,
      stdio: 'inherit',
      env: { ...process.env, ...env },
    });
  rmSync(`${root}apps/server/dist`, { recursive: true, force: true });
  run(['--filter', '@app/server', 'build']);
  run(['--filter', '@app/web', 'exec', 'vite', 'build', '--outDir', OUT, '--emptyOutDir'], {
    VITE_API_URL: SMOKE_API,
  });
}
