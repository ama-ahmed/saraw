import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { expect, test } from '@playwright/test';

// Scenario "One build command for both apps" (deployment spec). The root `build` script is
// `pnpm -r build`; each app's own build command is run here with `--outDir`, the server into
// one scratch folder and the web app into another, so they never write into the same place and
// the developer's apps/*/dist stay untouched. `VITE_API_URL` is removed from the environment so
// a value in the caller's shell cannot change the result.

const root = new URL('../../', import.meta.url).pathname;
const scratch = join(root, 'test-results', 'smoke-build');

/** Every file under a folder with its size and mtime; folders themselves are not listed. */
function listing(dir: string): string[] {
  if (!existsSync(dir)) return [];
  const found: string[] = [];
  const walk = (current: string): void => {
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      const path = join(current, entry.name);
      if (entry.isDirectory()) walk(path);
      else {
        const stats = statSync(path);
        found.push(`${relative(dir, path)} ${stats.size} ${stats.mtimeMs}`);
      }
    }
  };
  walk(dir);
  return found.sort();
}

const names = (dir: string): string[] => listing(dir).map((line) => line.split(' ')[0] as string);

test('the build command writes the server entry and the web page, and leaves apps/*/dist alone', () => {
  test.setTimeout(240_000);
  const rootPackage = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as {
    scripts: Record<string, string>;
  };
  // The repository's build command runs the `build` script of every workspace package ...
  expect(rootPackage.scripts.build).toBe('pnpm -r build');
  // ... so each app must have one, and each is run below into its own scratch folder.
  for (const app of ['apps/server', 'apps/web']) {
    const appPackage = JSON.parse(readFileSync(join(root, app, 'package.json'), 'utf8')) as {
      scripts: Record<string, string>;
    };
    expect(appPackage.scripts.build, `${app} has a build script`).toBeTruthy();
  }

  const serverOut = join(scratch, 'server');
  const webOut = join(scratch, 'web');
  rmSync(scratch, { recursive: true, force: true });
  mkdirSync(scratch, { recursive: true });

  const dists = ['apps/server/dist', 'apps/web/dist'].map((p) => join(root, p));
  const before = dists.map(listing);

  const env = { ...process.env };
  delete env.VITE_API_URL;
  const build = (app: string, outDir: string) =>
    execFileSync('pnpm', ['--filter', app, 'build', '--outDir', outDir], {
      cwd: root,
      env,
      stdio: 'pipe',
    });
  build('@app/server', serverOut);
  build('@app/web', webOut);

  expect(names(serverOut)).toContain('index.js');
  expect(names(webOut)).toContain('index.html');
  expect(dists.map(listing)).toEqual(before);
});
