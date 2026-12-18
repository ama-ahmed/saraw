import { execFile } from 'node:child_process';
import { describe, expect, it } from 'vitest';

const tsx = new URL('../node_modules/.bin/tsx', import.meta.url).pathname;
const entry = new URL('./index.ts', import.meta.url).pathname;

function start(stockCount: string): Promise<{ code: number | null; stderr: string }> {
  return new Promise((resolve) => {
    // PORT 0 so that a run that wrongly starts cannot collide with a dev server.
    const child = execFile(
      tsx,
      [entry],
      { env: { ...process.env, STOCK_COUNT: stockCount, PORT: '0' }, timeout: 15_000 },
      (error, _stdout, stderr) => {
        resolve({ code: error && 'code' in error ? (error.code as number) : 0, stderr });
      },
    );
    child.stdin?.end();
  });
}

describe('server start with an invalid STOCK_COUNT', () => {
  it.each(['0', '20001', 'abc'])(
    '%s: exits non-zero and names the range 1 to 20,000',
    async (v) => {
      const { code, stderr } = await start(v);
      expect(code).toBe(1);
      expect(stderr).toMatch(/1 to 20,000/);
    },
    20_000,
  );
});

describe('server start with an invalid CORS_ORIGIN', () => {
  it.each(['not a url', '*', 'https://a.com/path'])(
    '%s: exits non-zero and names the expected form',
    async (v) => {
      const { code, stderr } = await new Promise<{ code: number | null; stderr: string }>(
        (resolve) => {
          const child = execFile(
            tsx,
            [entry],
            { env: { ...process.env, CORS_ORIGIN: v, PORT: '0' }, timeout: 15_000 },
            (error, _stdout, err) =>
              resolve({ code: error && 'code' in error ? (error.code as number) : 0, stderr: err }),
          );
          child.stdin?.end();
        },
      );
      expect(code).toBe(1);
      expect(stderr).toMatch(/CORS_ORIGIN must be an origin such as https:\/\/app\.example\.com/);
    },
    20_000,
  );
});
