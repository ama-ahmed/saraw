# Permissions and hooks

## What is committed (`.claude/settings.json`)

- **Deny rules:** `git push`, global npm/pnpm/yarn installs, `brew install`, `corepack enable`.
- **Hooks:**
  - `PreToolUse` on Bash, `block-global-installs.mjs`: blocks global installs, global skill
    or OpenSpec installs, `curl | sh`, and `pip install`. Everything stays in the repo.
  - `PostToolUse` on edits, `format-edited-file.mjs`: Biome formats the file and applies safe
    fixes; remaining lint errors go straight back to the agent.
  - `SubagentStop` for agents that write code, `require-typecheck.mjs`: the agent cannot
    finish while `pnpm typecheck` fails (one retry, then the evaluate loop takes over).
- **Workflow git** (`.claude/scripts/workflow-git.mjs`, not a hook): the workflows' small
  agents commit and read the tree only through this script. It refuses to commit on `main`,
  writes the co-author line itself and checks the commit it made, so no agent types or
  rewords attribution.
- **Environment:** `OPENSPEC_TELEMETRY=0`, `PLAYWRIGHT_BROWSERS_PATH=0` (browsers go into
  `node_modules`).

## What is not committed: allow rules

Long workflow runs go faster without permission prompts for routine commands. Claude does
not add allow rules itself, because that would loosen its own permission checks. If you want
them, add these yourself to `.claude/settings.local.json` (git-ignored, personal):

```json
{
  "permissions": {
    "allow": [
      "Bash(pnpm check)",
      "Bash(pnpm lint)",
      "Bash(pnpm typecheck)",
      "Bash(pnpm test *)",
      "Bash(pnpm -s openspec *)",
      "Bash(pnpm exec playwright test *)",
      "Bash(git status *)",
      "Bash(git diff *)",
      "Bash(git log *)",
      "Bash(git branch --show-current)",
      "Bash(git add -A)",
      "Bash(git commit *)",
      "Bash(node .claude/scripts/workflow-git.mjs *)"
    ]
  }
}
```
