import { type ChildProcess, execFileSync, spawn } from 'node:child_process';

// The built server as its own process, started and stopped by the specs.

export const API = 'http://127.0.0.1:8280';
export const WEB = 'http://127.0.0.1:5280';
export const OTHER_WEB = 'http://127.0.0.1:5281';
const root = new URL('../../', import.meta.url).pathname;

export interface Running {
  child: ChildProcess;
  /** What the process wrote to stdout and stderr so far. */
  output: () => string;
  /** Resolves with the exit code once the process ends. */
  exited: Promise<number | null>;
}

/** `node apps/server/dist/index.js` on 8280 for the web app served from 5280. */
export async function startServer(env: Record<string, string> = {}): Promise<Running> {
  let text = '';
  const child = spawn('node', ['apps/server/dist/index.js'], {
    cwd: root,
    env: {
      ...process.env,
      PORT: '8280',
      HOST: '127.0.0.1',
      CORS_ORIGIN: WEB,
      ...env,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  child.stdout?.on('data', (chunk) => {
    text += String(chunk);
  });
  child.stderr?.on('data', (chunk) => {
    text += String(chunk);
  });
  const exited = new Promise<number | null>((resolve) =>
    child.once('exit', (code) => resolve(code)),
  );
  const running: Running = { child, output: () => text, exited };
  const deadline = Date.now() + 20_000;
  // Wait for this child's own line, so a server already on 8280 is never taken for the new one.
  while (Date.now() < deadline) {
    if (child.exitCode !== null || child.signalCode !== null) {
      throw new Error(`the server exited at start: ${text}`);
    }
    if (/server listening on/.test(text)) {
      const response = await fetch(`${API}/health`).catch(() => undefined);
      if (response?.ok) return running;
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  child.kill('SIGKILL');
  throw new Error(
    `the server did not print its listening line and answer /health within 20 s: ${text}`,
  );
}

/** Stops the process if it still runs, and waits for it. */
export async function stopServer(running: Running | undefined): Promise<void> {
  if (!running || running.child.exitCode !== null || running.child.signalCode !== null) return;
  running.child.kill('SIGTERM');
  const timer = setTimeout(() => running.child.kill('SIGKILL'), 7000);
  await running.exited;
  clearTimeout(timer);
}

/** The command line of a process, as `ps` shows it. */
export function commandOf(pid: number): string {
  return execFileSync('ps', ['-o', 'command=', '-p', String(pid)], { encoding: 'utf8' }).trim();
}
