import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const serverDir = new URL('..', import.meta.url).pathname;
const RUNTIME_PACKAGES = new Set(['fastify', '@fastify/websocket', 'zod', 'ws']);

let outDir = '';
const files: string[] = [];

function walk(dir: string): void {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) walk(path);
    else files.push(path);
  }
}

beforeAll(() => {
  outDir = mkdtempSync(join(tmpdir(), 'server-build-'));
  execFileSync('pnpm', ['exec', 'tsc', '-p', 'tsconfig.build.json', '--outDir', outDir], {
    cwd: serverDir,
  });
  walk(outDir);
}, 60_000);

afterAll(() => {
  if (outDir) rmSync(outDir, { recursive: true, force: true });
});

function specifiers(source: string): string[] {
  const found: string[] = [];
  const pattern = /(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+|\brequire\s*\(\s*)(["'])([^"']+)\1/g;
  for (const match of source.matchAll(pattern)) if (match[2]) found.push(match[2]);
  return found;
}

describe('server build output', () => {
  it('writes the entry and no test file', () => {
    const names = files.map((f) => f.slice(outDir.length + 1));
    expect(names).toContain('index.js');
    expect(names.filter((n) => /\.test\.|test-client/.test(n))).toEqual([]);
  });

  it('imports only runtime packages, node: modules and relative paths', () => {
    const js = files.filter((f) => f.endsWith('.js'));
    expect(js.length).toBeGreaterThan(5);
    const bad: string[] = [];
    for (const file of js) {
      for (const spec of specifiers(readFileSync(file, 'utf8'))) {
        if (spec.startsWith('node:')) continue;
        if (spec.startsWith('./') || spec.startsWith('../')) {
          if (!spec.endsWith('.js')) bad.push(`${file}: ${spec}`);
          continue;
        }
        const name = spec.startsWith('@')
          ? spec.split('/').slice(0, 2).join('/')
          : spec.split('/')[0];
        if (!name || !RUNTIME_PACKAGES.has(name)) bad.push(`${file}: ${spec}`);
      }
    }
    expect(bad).toEqual([]);
  });
});

// Scenario "One build command for both apps" (deployment spec): the repository's build command
// leaves the server's output and the web app's output. The root `build` script is run as it is,
// with `--outDir` appended (pnpm hands it to each app's build), so both apps write into a scratch
// folder and the developer's apps/*/dist stay untouched.

const rootDir = resolve(serverDir, '..', '..');
const mtime = (path: string): number | null => (existsSync(path) ? statSync(path).mtimeMs : null);

describe('the repository build command', () => {
  let scratch = '';

  beforeAll(() => {
    scratch = mkdtempSync(join(tmpdir(), 'root-build-'));
  });

  afterAll(() => {
    if (scratch) rmSync(scratch, { recursive: true, force: true });
  });

  it('writes the server entry (index.js) and the web page (index.html)', () => {
    const rootPackage = JSON.parse(readFileSync(join(rootDir, 'package.json'), 'utf8')) as {
      scripts: Record<string, string>;
    };
    expect(rootPackage.scripts.build).toBeTruthy();
    const dists = ['apps/server/dist', 'apps/web/dist'].map((p) => join(rootDir, p));
    const before = dists.map(mtime);

    execFileSync('pnpm', ['build', '--outDir', scratch], { cwd: rootDir, stdio: 'pipe' });

    expect(existsSync(join(scratch, 'index.js'))).toBe(true);
    expect(existsSync(join(scratch, 'index.html'))).toBe(true);
    expect(dists.map(mtime)).toEqual(before);
  }, 180_000);
});
