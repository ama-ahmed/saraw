import { type ChildProcess, spawn } from 'node:child_process';
import { once } from 'node:events';
import { afterEach, describe, expect, it } from 'vitest';

const entry = new URL('./index.ts', import.meta.url).pathname;
const cwd = new URL('..', import.meta.url).pathname;

interface Closed {
  code: number;
  reason: string;
}

interface Run {
  child: ChildProcess;
  output: () => { stdout: string; stderr: string };
  exited: Promise<number | null>;
  /** Resolves with the address printed once the server listens. */
  address: Promise<string>;
}

const running: ChildProcess[] = [];

function run(env: Record<string, string>): Run {
  // `node --import tsx` so that a signal reaches the server itself, not a wrapper.
  const child = spawn(process.execPath, ['--import', 'tsx', entry], {
    cwd,
    env: { ...process.env, PORT: '0', ...env },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  running.push(child);
  let stdout = '';
  let stderr = '';
  let onAddress: (a: string) => void = () => {};
  const address = new Promise<string>((resolve) => {
    onAddress = resolve;
  });
  child.stdout?.on('data', (d: Buffer) => {
    stdout += d.toString();
    const match = /server listening on (http:\/\/\S+)/.exec(stdout);
    if (match?.[1]) onAddress(match[1]);
  });
  child.stderr?.on('data', (d: Buffer) => {
    stderr += d.toString();
  });
  const exited = once(child, 'exit').then(([code]) => code as number | null);
  return { child, output: () => ({ stdout, stderr }), exited, address };
}

afterEach(() => {
  for (const child of running.splice(0)) child.kill('SIGKILL');
});

describe('settings checked by the real entry', () => {
  it.each(['abc', '-1', '65536', '80.5', ''])(
    'PORT "%s": exit 1, names PORT and the range, no stack trace',
    async (port) => {
      const r = run({ PORT: port });
      expect(await r.exited).toBe(1);
      const { stderr, stdout } = r.output();
      expect(stderr).toMatch(/Invalid server settings:/);
      expect(stderr).toMatch(/PORT.*whole number from 0 to 65535/);
      expect(stderr).not.toMatch(/\n\s+at /);
      expect(stdout).not.toMatch(/listening/);
    },
    20_000,
  );

  it.each(['', '   '])(
    'HOST "%s": exit 1 and names HOST',
    async (host) => {
      const r = run({ HOST: host });
      expect(await r.exited).toBe(1);
      expect(r.output().stderr).toMatch(/HOST/);
    },
    20_000,
  );

  it('three bad settings: one output names all three', async () => {
    const r = run({ PORT: 'abc', CORS_ORIGIN: '*', STOCK_COUNT: '0' });
    expect(await r.exited).toBe(1);
    const { stderr } = r.output();
    expect(stderr.match(/Invalid server settings:/g)).toHaveLength(1);
    expect(stderr).toMatch(/PORT/);
    expect(stderr).toMatch(/CORS_ORIGIN must be an origin such as https:\/\/app\.example\.com/);
    expect(stderr).toMatch(/STOCK_COUNT.*1 to 5,000/);
    expect(stderr).not.toMatch(/\n\s+at /);
  }, 20_000);

  it('PORT=0 listens and prints the address', async () => {
    const r = run({});
    expect(await r.address).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
    r.child.kill('SIGTERM');
    await r.exited;
  }, 20_000);

  it('a port already in use: exit 1 and one line naming the address', async () => {
    const first = run({});
    const url = new URL(await first.address);
    const second = run({ PORT: url.port });
    expect(await second.exited).toBe(1);
    const lines = second.output().stderr.trim().split('\n');
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatch(new RegExp(`^Cannot listen on 127\\.0\\.0\\.1:${url.port}: `));
    first.child.kill('SIGTERM');
    await first.exited;
  }, 20_000);
});

describe('graceful shutdown by the real entry', () => {
  function open(url: string): Promise<{ socket: WebSocket; closed: Promise<Closed> }> {
    const socket = new WebSocket(url);
    const closed = new Promise<Closed>((resolve) =>
      socket.addEventListener('close', (e) => resolve(e)),
    );
    return new Promise((resolve, reject) => {
      socket.addEventListener('open', () => resolve({ socket, closed }));
      socket.addEventListener('error', () => reject(new Error('cannot connect')));
    });
  }

  it('SIGTERM closes two subscribed sockets with 1001 and exits 0 within 5 s', async () => {
    const r = run({});
    const wsUrl = `${(await r.address).replace('http', 'ws')}/ws?v=1`;
    const clients = await Promise.all([open(wsUrl), open(wsUrl)]);
    for (const { socket } of clients) {
      socket.send(JSON.stringify({ type: 'subscribe', symbols: ['AAPL'] }));
    }
    await new Promise((resolve) => setTimeout(resolve, 300));
    const started = Date.now();
    r.child.kill('SIGTERM');
    const events = await Promise.all(clients.map((c) => c.closed));
    for (const event of events) {
      expect(event.code).toBe(1001);
      expect(event.reason).toBe('server shutting down');
    }
    expect(await r.exited).toBe(0);
    expect(Date.now() - started).toBeLessThan(5_000);
  }, 20_000);

  it('SIGINT with no clients exits 0 within 5 s', async () => {
    const r = run({});
    await r.address;
    const started = Date.now();
    r.child.kill('SIGINT');
    expect(await r.exited).toBe(0);
    expect(Date.now() - started).toBeLessThan(5_000);
    expect(r.output().stdout).toMatch(/shutting down/);
  }, 20_000);

  it('a socket opened after the signal is not accepted', async () => {
    const r = run({});
    const wsUrl = `${(await r.address).replace('http', 'ws')}/ws?v=1`;
    const { closed } = await open(wsUrl);
    r.child.kill('SIGTERM');
    await closed;
    let accepted = false;
    try {
      await open(wsUrl);
      accepted = true;
    } catch {
      // refused
    }
    expect(accepted).toBe(false);
    await r.exited;
  }, 20_000);
});
