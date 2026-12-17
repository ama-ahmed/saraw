# 0006. Use OpenSpec for spec-driven changes, installed in the project only

Status: accepted · Date: 2026-12-17

## Context
The brief asks to see how AI is used. Specs written before code, with scenarios that tests
must cover, make that visible and give the agents a shared source of truth.

## Options
- A. OpenSpec (lightweight: proposal, design, tasks, spec scenarios per change).
- B. GitHub Spec Kit (heavier, more phases).
- C. Our own `docs/specs/` and plan mode.

## Decision
A, used lightly: one change per feature. `build-feature` replaces `/openspec-apply-change`.

## Project-only setup
- Installed as a dev dependency, run with `pnpm -s openspec`. The official install is
  global (`~/.local/bin`, `npm -g` or Homebrew); we do not use it.
- `openspec init --scope project`: its skills are in `.agents/skills/`, linked from
  `.claude/skills/`.
- Telemetry off (`OPENSPEC_TELEMETRY=0`), because its own switch is a global config file.
- `init` wrote a project registry to `~/.local/share/openspec/projects.json`. We removed it
  and point OpenSpec's data and config folders into `.cache/` (git-ignored).

## Trade-offs
Some ceremony per feature, in exchange for specs reviewers can read and scenarios tests must
cover. C would be lighter but not a recognizable method.
