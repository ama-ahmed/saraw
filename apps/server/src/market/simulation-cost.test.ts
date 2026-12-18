import { execFileSync, spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const serverDir = new URL('../..', import.meta.url).pathname;
// Inside node_modules so that the build finds the server's dependencies.
const cacheDir = join(serverDir, 'node_modules', '.cache');
let outDir = '';

beforeAll(() => {
  mkdirSync(cacheDir, { recursive: true });
  outDir = mkdtempSync(join(cacheDir, 'cost-build-'));
  execFileSync('pnpm', ['exec', 'tsc', '-p', 'tsconfig.build.json', '--outDir', outDir], {
    cwd: serverDir,
  });
}, 90_000);

afterAll(() => {
  if (outDir) rmSync(outDir, { recursive: true, force: true });
});

/** CPU time of a process in seconds, from `ps` (`1:02.34` or `01:02:03`). */
function cpuSeconds(pid: number): number {
  const text = execFileSync('ps', ['-o', 'cputime=', '-p', String(pid)], { encoding: 'utf8' });
  return text
    .trim()
    .split(':')
    .reduce((total, part) => total * 60 + Number(part), 0);
}

describe('simulation cost at 20,000 stocks', () => {
  it('the built server with no client uses less than 1.5 s of CPU in 10 s', async () => {
    const child = spawn(process.execPath, [join(outDir, 'index.js')], {
      cwd: serverDir,
      env: { ...process.env, PORT: '0' },
      stdio: ['ignore', 'pipe', 'inherit'],
    });
    try {
      await new Promise<void>((resolve, reject) => {
        child.once('exit', () => reject(new Error('the server exited before listening')));
        child.stdout.on('data', (chunk: Buffer) => {
          if (/server listening on/.test(chunk.toString())) resolve();
        });
      });
      // Let start-up work (building the universe, loading modules) finish first.
      await new Promise((resolve) => setTimeout(resolve, 1500));
      const pid = child.pid as number;
      const before = cpuSeconds(pid);
      const started = performance.now();
      await new Promise((resolve) => setTimeout(resolve, 10_000));
      const cpu = cpuSeconds(pid) - before;
      const wall = (performance.now() - started) / 1000;
      console.log(
        `built server, 20,000 stocks, no client: ${cpu.toFixed(2)} s of CPU in ${wall.toFixed(1)} s ` +
          `(${((cpu / wall) * 100).toFixed(1)} % of one core)`,
      );
      expect(cpu).toBeLessThan(1.5);
    } finally {
      child.kill('SIGTERM');
    }
  }, 60_000);
});
