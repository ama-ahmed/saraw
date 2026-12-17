// PostToolUse hook (Edit|Write|MultiEdit): formats the edited file with Biome and applies safe
// fixes. If lint errors remain, exit code 2 shows them to the agent so it fixes them now.
//
// Biome runs from the root of the checkout the file is in. In a git worktree session
// CLAUDE_PROJECT_DIR is still the main checkout, and Biome run from there ignores every file
// under .claude/worktrees/ (git excludes that folder), so the worktree's own root is used.
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { dirname, relative, resolve } from 'node:path';

const input = JSON.parse(readFileSync(0, 'utf8') || '{}');
const projectDir = process.env.CLAUDE_PROJECT_DIR ?? input.cwd ?? process.cwd();
const filePath = input?.tool_input?.file_path;
if (!filePath) process.exit(0);

const absolute = resolve(projectDir, filePath);
const supported = /\.(ts|tsx|js|jsx|mjs|cjs|json|jsonc|css)$/.test(absolute);
if (!supported || !existsSync(absolute)) process.exit(0);

// The root of the checkout a folder is in, and the repository it belongs to. The main checkout
// and all its worktrees share one common git folder.
function checkout(dir) {
  const result = spawnSync(
    'git',
    ['rev-parse', '--path-format=absolute', '--show-toplevel', '--git-common-dir'],
    { cwd: dir, encoding: 'utf8' },
  );
  if (result.status !== 0) return null;
  const [root, repository] = result.stdout.trim().split('\n');
  return { root, repository };
}

// Only files of this project, in its main checkout or one of its worktrees.
const file = checkout(dirname(absolute));
const project = checkout(projectDir);
if (!file || !project || file.repository !== project.repository) process.exit(0);

const rel = relative(file.root, realpathSync(absolute));
const outside = rel.startsWith('..');
const vendored = /^(\.claude\/(skills|workflows)|\.agents|openspec|node_modules)\//.test(rel);
if (outside || vendored) process.exit(0);

// A new worktree may not have its own node_modules yet: then use the main checkout's Biome.
const biome = [file.root, projectDir]
  .map((dir) => resolve(dir, 'node_modules/.bin/biome'))
  .find((path) => existsSync(path));
if (!biome) process.exit(0);

// --no-errors-on-unmatched: a file that biome.json or .gitignore excludes is skipped, not an error.
const result = spawnSync(
  biome,
  ['check', '--write', '--files-ignore-unknown=true', '--no-errors-on-unmatched', rel],
  { cwd: file.root, encoding: 'utf8' },
);
if (result.status !== 0) {
  const output = `${result.stdout}\n${result.stderr}`.trim().split('\n').slice(-40).join('\n');
  process.stderr.write(`Biome found problems in ${rel} after formatting:\n${output}\n`);
  process.exit(2);
}
process.exit(0);
