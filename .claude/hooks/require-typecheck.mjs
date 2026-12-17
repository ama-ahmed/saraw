// SubagentStop hook for agents that write code: they may not finish while typecheck fails.
// Exit code 2 keeps the agent working and shows it the errors. To avoid an endless loop, a
// second stop attempt (stop_hook_active) is allowed through; the evaluate loop catches the rest.
//
// Typecheck runs from the root of the checkout the agent works in (its cwd). In a git worktree
// session CLAUDE_PROJECT_DIR is still the main checkout, and typecheck run from there would
// check main's code instead of the worktree's edits, so the worktree's own root is used.
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const input = JSON.parse(readFileSync(0, 'utf8') || '{}');
if (input.stop_hook_active) process.exit(0);

const projectDir = process.env.CLAUDE_PROJECT_DIR ?? input.cwd ?? process.cwd();

// The root of the checkout a folder is in, and the repository it belongs to. The main checkout
// and all its worktrees share one common git folder.
function checkout(dir) {
  if (!dir || !existsSync(dir)) return null;
  const result = spawnSync(
    'git',
    ['rev-parse', '--path-format=absolute', '--show-toplevel', '--git-common-dir'],
    { cwd: dir, encoding: 'utf8' },
  );
  if (result.status !== 0) return null;
  const [root, repository] = result.stdout.trim().split('\n');
  return { root, repository };
}

// The agent's checkout when it is this project's main checkout or one of its worktrees;
// otherwise the project directory, as before.
const project = checkout(projectDir);
const session = checkout(input.cwd);
const root = project && session?.repository === project.repository ? session.root : projectDir;

// A new worktree has no node_modules until it is installed, and typecheck cannot run without it.
if (!existsSync(resolve(root, 'node_modules'))) {
  process.stderr.write(
    `Typecheck cannot run: ${root} has no node_modules. Run ` +
      '`pnpm install --frozen-lockfile --offline` there (it adds no packages), then finish.\n',
  );
  process.exit(2);
}

// The root `typecheck` script (`pnpm -r typecheck`), with two changes so the agent sees every
// error in its one chance: no `-s`, which hid the tsc errors, and --no-bail, so one failing app
// does not stop the others. It fails exactly when `pnpm typecheck` fails.
const result = spawnSync('pnpm', ['-r', '--no-bail', 'typecheck'], {
  cwd: root,
  encoding: 'utf8',
});

if (result.status !== 0) {
  const output = `${result.stdout}\n${result.stderr}`.trim().split('\n').slice(-60).join('\n');
  process.stderr.write(`Typecheck fails in ${root}. Fix these before you finish:\n${output}\n`);
  process.exit(2);
}
process.exit(0);
