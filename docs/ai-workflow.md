# AI workflow

How this app was built with Claude Code, and a log of every run.

## Setup at a glance

| Piece | Where | What it does |
|---|---|---|
| Project rules | `CLAUDE.md` | Layout, commands, rules every agent follows, quality targets |
| API contract | `docs/api/` | What the two apps agree on, with JSON examples; the apps share no code |
| Agents | `.claude/agents/` | contract, backend, frontend, code review, UI review, tests, scripted checks; each with its own model, effort, tools and preloaded skills |
| Workflows | `.claude/workflows/` | `build-feature` (parallel build) and `evaluate-optimize` (review-and-fix loop) |
| Skills | `.claude/skills/`, `.agents/skills/` | 6 external (vetted, pinned), 4 written here, 7 from OpenSpec; see `docs/ai-setup/skills.md` |
| Hooks and permissions | `.claude/settings.json`, `.claude/hooks/` | Block global installs, format every edit, no finishing on type errors; see `docs/ai-setup/permissions.md` |
| Specs | `openspec/` | One change per feature: proposal, design, tasks, scenarios |
| Decisions | `docs/decisions/` | One note per real choice, with trade-offs |

## Flow per feature

```
1. Spec (OpenSpec proposal) ................................ user approves   [orchestrator, Opus]
2. Contract (docs/api) + list of new packages ............... user approves   [contract-agent, Opus]
   ── one workflow run: build-feature ───────────────────────────────────────────
3. Build: backend-agent ∥ frontend-agent                                     [Sonnet]
4. evaluate-optimize (up to 4 rounds)
     evaluate: scripted checks [Haiku] + routed reviewers [Opus/Sonnet] + spec check [Opus] + scenario-to-test check [Sonnet]
     optimize: each blocking finding → the agent that owns that code
     stop:     clean │ stuck │ cap reached │ needs a decision
   ───────────────────────────────────────────────────────────────────────────────
5. Report to the user: status, rounds, fixes, nits, open decisions .... user approves
6. Commit, archive the OpenSpec change, add the run to the log below
```

Why it looks like this: `docs/decisions/0003` (loop), `0005` (orchestration and models),
`0006` (OpenSpec).

## Log

### Session 0: planning and setup (2026-12-17)

**Investigation.** Claude read the brief and the earlier prototype (`stocks/`, not in this
repo) and reported bugs with evidence: a replay of the server's window math (2,026 rows sent
for a 16-row viewport), a detail page that never updated past stock 61, stale prices
persisted forever, and a worker pipeline that copied each message four times. The user
corrected one point (the 61-row window is intended buffer) and decided on each finding.

**Decisions taken together:** decisions 0001 to 0011. Points the user drove:
- Vite + React; mention Next.js for SEO but skip it for a take-home.
- Watchlist in localStorage, not the backend.
- A ticks-per-second control on the list for performance testing.
- Evaluate tablecn; then write down why we build our own list.
- The review-and-fix loop belongs inside the orchestration, not as a separate step.
- Quality target raised from 55 to 110+ FPS, based on the user's own measurement of tablecn.
- Everything (skills, tools, config) stays inside the project folder.

**Setup done by the orchestrator directly** (the orchestration has to exist before it can run):
- Repo skeleton, pnpm workspaces, TypeScript 7, Biome, Vitest; `pnpm check` green.
- Skills installed project-only and vetted (one local patch: `shadcn`, pinned CLI).
- OpenSpec installed locally; a registry file it wrote to the home folder was removed and
  redirected into the project.
- Agents, hooks, the two workflows. The workflows' stop rules were dry-run with fake agents
  (9 cases) before first use.

**Course corrections worth noting:**
- Biome 2.6 formats Markdown and would have broken the YAML headers of agent and skill
  files; Markdown is excluded.
- The UI reviewer and test engineer both start the app through Playwright on the same
  ports, so the loop runs them one after the other instead of in parallel.
- After the first setup was committed, the user challenged the shared `packages/contracts`
  package: it ties the two apps together, while they should be deployable on their own.
  Claude first argued for keeping a shared, enforced schema; the user held that independent
  deployment matters more. The package was replaced with a written contract (`docs/api`),
  separate types per app, example tests, a boundary check and compatibility rules
  (decision 0011).
