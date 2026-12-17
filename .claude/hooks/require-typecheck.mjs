// SubagentStop hook for agents that write code: they may not finish while typecheck fails.
// Exit code 2 keeps the agent working and shows it the errors. To avoid an endless loop, a
// second stop attempt (stop_hook_active) is allowed through; the evaluate loop catches the rest.
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const input = JSON.parse(readFileSync(0, 'utf8') || '{}');
if (input.stop_hook_active) process.exit(0);

const projectDir = process.env.CLAUDE_PROJECT_DIR ?? input.cwd ?? process.cwd();
const result = spawnSync('pnpm', ['-s', 'typecheck'], { cwd: projectDir, encoding: 'utf8' });

if (result.status !== 0) {
  const output = `${result.stdout}\n${result.stderr}`.trim().split('\n').slice(-60).join('\n');
  process.stderr.write(`Typecheck fails. Fix these before you finish:\n${output}\n`);
  process.exit(2);
}
process.exit(0);
