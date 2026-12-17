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

### Session 1: feature 1, market data stream (2026-12-17)

OpenSpec change `market-data-stream`, archived as
`openspec/changes/archive/2026-12-17-market-data-stream/`. Branch `feat/market-data-stream`.

**What was built.** Server: a universe of 151 real tickers (up to 5,000 with `STOCK_COUNT`), a
price simulator, and the price socket at `/ws?v=1` (`hello`, `subscribe`/`unsubscribe`,
`config`, `snapshot`, batched `quotes` with `seq`, `heartbeat`, `error`). Web: one
`MarketSocket` outside React, `decode()` with the web app's own zod schemas, a quote store
flushed once per animation frame, reference-counted subscriptions, `useQuote` and
`useConnectionState`. No UI yet. Contract: `docs/api/socket.md` final, 8 JSON examples,
decision 0012. Three specs (32 requirements, 78 scenarios), 192 tests.

**Gates.**

| Gate | What the user approved |
|---|---|
| Proposal | Scope, a new `hello` message, rejecting a wrong version after the handshake, no debug page (`noUi`), `STOCK_COUNT` at start, per-quote validation, defaults (10 ticks/s, 5 s heartbeat, 1,000 symbols) |
| Contract | `socket.md` and examples; 1009 close for messages over 64 KB; ping every 5 s; packages `@fastify/websocket` ^11.3.8, `@types/ws` ^8.18.2 (added by contract-agent: the plugin's types need it), `happy-dom` ^21.0.4 (dev) |
| Run report | Fix all findings before archiving (twice) |

**Runs.**

| Run | Agents | Result |
|---|---|---|
| `build-feature` (`noUi`) | 7: backend ∥ frontend, commit, checks, code-reviewer (Opus), contract-agent, test-engineer | Clean in 1 round, 0 blocking, 2 needs-decision (the same issue), 13 nits; 117 tests |
| Fix round 1 (subagents) | contract → backend ∥ frontend → test-engineer | Client cap of 1,000 symbols, calmer prices, exact `v=1`, the nits; every scenario mapped to a test; 178 tests |
| `evaluate-optimize` | 4 | Clean in 1 round, 2 new needs-decision (below), 7 nits |
| Fix round 2 (subagents) | contract → backend ∥ frontend ∥ test-engineer | Snapshot rule, outgoing messages checked against the contract, the nits; 192 tests |
| `evaluate-optimize` | 4 | Clean in 1 round; 1 needs-decision (the skill edit, already approved), 4 nits: logged below |

Roughly 1.0M agent tokens in the three workflow runs and 0.45M in the direct subagents.
Measured: one simulator step at 5,000 symbols takes about 0.07 ms; the first JavaScript download
is 94 KB gzipped (budget 200 KB).

**What the loop did not catch, and what did.**
- *Prices far too jumpy* (3–5 % in 20 s; real large caps move 1–2 % a day). Found by the
  orchestrator's hand check through the dev proxy, not by a reviewer: the spec allowed it. The
  user chose a step about 10 times smaller; a seeded one-minute run now moves 0.34 % (median).
- *More than 1,000 symbols* would silently get no prices while the state said `live`.
  code-reviewer and contract-agent both raised it as needs-decision; the user chose a client cap
  with a waiting queue.
- *Prices could freeze after a server restart* on a host whose clock is behind: the store
  rejected quotes by `ts` across server runs. Found in the second review. Fix: a `snapshot`
  always replaces the stored quote.
- *The web app's outgoing messages were never checked against the contract*: a renamed field
  would have passed every web test. The rule now says each app checks both directions
  (`market-data-contract` skill, `docs/api/README.md`).

**Course corrections worth noting.**
- The first test-engineer pass matched scenario names against test names with grep and missed
  partial coverage; tasks 4.1 and 4.2 were left undone while the loop reported clean. A second
  pass with an explicit brief (read the test bodies, check every THEN line) added 40 tests.
- Two agents ticking `tasks.md` at the same time lost ticks. From the fix rounds on, the
  orchestrator ticks tasks after checking the tests exist.
- The workflow's commit agent wrote a "Claude Haiku 5.5" co-author line instead of the line the
  script gives it (its own attribution instruction won). Commit `bd8423b` keeps it.
- The skill edit in fix round 2 was approved by the user as part of that round; the last
  review flagged it as process work inside a feature branch.
- A Vite dev server on port 5173, started before the session, was used for the hand check and
  left running.

**Follow-ups.**
- Stock list feature: Playwright and a live socket smoke spec; settle REST paths (the dev proxy
  forwards `/api` without stripping it, while `GET /health` has no prefix); measure server CPU
  at 60 ticks/s with 1,000 subscriptions and `decode` cost (0007, 0012).
- Tests: `clientExamples.test.ts` never disposes its `MarketSocket`s (real 12.5 s watchdogs stay
  armed); the restart test in `marketSocket.test.ts` advances past the connect timeout; the
  example type check does not tell integers from floats; one real-socket rate test uses a fixed
  1 s window; "prices move without clients" has no single app-level test.
- Web: make the `source` argument of `QuoteStore.apply` required, so a snapshot can never be
  treated as `quotes` by default.
- Contract: `docs/api/README.md` should say the web app checks "every REST response example for
  an endpoint it calls" (it does not call `GET /health`).
- Workflows: done in `41e6bf1` (branch `chore/workflow-fixes`). test-engineer reads the test
  bodies and checks every THEN and AND line; builders return the ids of finished tasks and one
  small agent ticks them before the build commit; the commit agent keeps the given trailer. The
  builder agent definitions no longer say to tick tasks. Dry-run with fake agents (14 cases);
  not yet tried in a real run.
- Workflows, still open: neither script does or ticks a change's Tests tasks (the orchestrator
  still does); the format hook builds paths from the main checkout, so in a worktree it reports
  false Biome errors on `.claude/workflows/*.js`; a new worktree needs
  `pnpm install --frozen-lockfile` before `pnpm check`.
