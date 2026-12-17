// PostToolUse hook (Edit|Write|MultiEdit): formats the edited file with Biome and applies safe
// fixes. If lint errors remain, exit code 2 shows them to the agent so it fixes them now.
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { relative, resolve } from 'node:path';

const input = JSON.parse(readFileSync(0, 'utf8') || '{}');
const projectDir = process.env.CLAUDE_PROJECT_DIR ?? input.cwd ?? process.cwd();
const filePath = input?.tool_input?.file_path;
if (!filePath) process.exit(0);

const rel = relative(projectDir, resolve(projectDir, filePath));
const outside = rel.startsWith('..');
const vendored = /^(\.claude\/(skills|workflows)|\.agents|openspec|node_modules)\//.test(rel);
const supported = /\.(ts|tsx|js|jsx|mjs|cjs|json|jsonc|css)$/.test(rel);
if (outside || vendored || !supported || !existsSync(resolve(projectDir, rel))) process.exit(0);

const biome = resolve(projectDir, 'node_modules/.bin/biome');
if (!existsSync(biome)) process.exit(0);

const result = spawnSync(biome, ['check', '--write', '--files-ignore-unknown=true', rel], {
  cwd: projectDir,
  encoding: 'utf8',
});
if (result.status !== 0) {
  const output = `${result.stdout}\n${result.stderr}`.trim().split('\n').slice(-40).join('\n');
  process.stderr.write(`Biome found problems in ${rel} after formatting:\n${output}\n`);
  process.exit(2);
}
process.exit(0);
