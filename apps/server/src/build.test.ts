import { execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const serverDir = new URL('..', import.meta.url).pathname;
const RUNTIME_PACKAGES = new Set(
  Object.keys(
    (
      JSON.parse(readFileSync(join(serverDir, 'package.json'), 'utf8')) as {
        dependencies: Record<string, string>;
      }
    ).dependencies,
  ),
);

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
