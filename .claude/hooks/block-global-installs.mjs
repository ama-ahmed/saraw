// PreToolUse hook (Bash): blocks commands that would install or write outside this project.
// Exit code 2 blocks the command and shows the message to the agent.
import { readFileSync } from 'node:fs';

const input = JSON.parse(readFileSync(0, 'utf8') || '{}');
const command = String(input?.tool_input?.command ?? '');

const RULES = [
  [/\b(npm|pnpm|bun)\s+(i|install|add)\b[^|;&]*\s(-g|--global)\b/, 'global package install'],
  [/\byarn\s+global\b/, 'global package install'],
  [/\bskills(@[\w.-]+)?\s+add\b[^|;&]*\s(-g|--global)\b/, 'global skill install'],
  [/\bopenspec\s+init\b[^|;&]*--scope[\s=]+global\b/, 'global OpenSpec install'],
  [/\bbrew\s+(install|tap)\b/, 'Homebrew install'],
  [/\bcorepack\s+enable\b/, 'global package-manager shims'],
  [/\bpipx?\s+install\b(?![^|;&]*--target)/, 'pip install outside the project'],
  [/\b(curl|wget)\b[^|;]*\|\s*(sudo\s+)?(sh|bash|zsh)\b/, 'piping a download into a shell'],
];

for (const [pattern, what] of RULES) {
  if (pattern.test(command)) {
    process.stderr.write(
      `Blocked by project hook: ${what}. Everything in this project stays inside the repo ` +
        '(see CLAUDE.md rule 4). Use a project-local install, or ask the user.\n',
    );
    process.exit(2);
  }
}
process.exit(0);
