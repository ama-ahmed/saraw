// Fails when an app reaches into another app or into shared code.
// The server and the web app are deployed separately: the only thing they share is the
// written contract in docs/api (see docs/decisions/0011). Test files may read the contract's
// examples; nothing else may leave its own app folder.
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const appsDir = join(root, 'apps');
const examplesDir = join(root, 'docs', 'api', 'examples');
const SKIP = new Set(['node_modules', 'dist', 'coverage', 'test-results', 'playwright-report']);
const CODE = /\.(ts|tsx|mts|cts|js|jsx|mjs|cjs)$/;
const TEST = /\.(test|spec)\.(ts|tsx|js|mjs)$/;
const SPECIFIER =
  /(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+|\brequire\s*\(\s*|\bnew\s+URL\s*\(\s*)(['"`])([^'"`]+)\1/g;

const problems = [];
const inside = (dir, path) => path === dir || path.startsWith(dir + sep);

function* files(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (SKIP.has(entry.name)) continue;
    const path = join(dir, entry.name);
    if (entry.isDirectory()) yield* files(path);
    else if (CODE.test(entry.name)) yield path;
  }
}

for (const app of readdirSync(appsDir, { withFileTypes: true })) {
  if (!app.isDirectory()) continue;
  const appDir = join(appsDir, app.name);

  const pkg = JSON.parse(readFileSync(join(appDir, 'package.json'), 'utf8'));
  for (const field of ['dependencies', 'devDependencies', 'peerDependencies']) {
    for (const [name, version] of Object.entries(pkg[field] ?? {})) {
      if (String(version).startsWith('workspace:')) {
        problems.push(`apps/${app.name}/package.json: depends on workspace package ${name}`);
      }
    }
  }

  for (const file of files(appDir)) {
    const source = readFileSync(file, 'utf8');
    for (const [, , specifier] of source.matchAll(SPECIFIER)) {
      const where = relative(root, file);
      if (specifier.startsWith('@app/')) {
        problems.push(`${where}: imports ${specifier}`);
        continue;
      }
      if (!specifier.startsWith('.')) continue;
      const target = resolve(dirname(file), specifier.split('?')[0]);
      if (inside(appDir, target)) continue;
      if (TEST.test(file) && inside(examplesDir, target)) continue;
      problems.push(`${where}: reaches outside apps/${app.name} with ${specifier}`);
    }
  }
}

if (problems.length) {
  console.error('App boundary check failed. Apps share only the contract in docs/api:');
  for (const p of problems) console.error(`  - ${p}`);
  process.exit(1);
}
console.log('App boundaries OK: no app imports another app or shared code.');
