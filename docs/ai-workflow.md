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
3. Build: backend-agent ∥ frontend-agent, then test-engineer (Tests tasks)   [Sonnet]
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

### Session 2: feature 2, stock list (2026-12-17)

OpenSpec change `stock-list`, archived as `openspec/changes/archive/2026-12-17-stock-list/`.
Branch `feat/stock-list`. Run by a session started from the orchestrator session.

**What was built.** Server: `GET /api/stocks` (symbol, name, sector) with an `ETag`,
`Cache-Control: no-cache` and `304`; `CORS_ORIGIN` for one exact origin; REST errors
`not_found`, `bad_request` and `internal_error` under `/api`, with `/health` left at the root.
Web: the Markets screen on Tailwind and shadcn/ui (Base UI) with the approved design. It has:
- a window-scrolled virtual list: a table on desktop, cards on phone;
- price cells that read quotes without subscribing, while the list owns a subscription window
  (rows on screen plus one screen each side, 150 ms throttle);
- a price flash through the Web Animations API, search, and sort by symbol or sector;
- the 1/10/30/60 updates control and a stats panel;
- banners for reconnecting, offline and out of date;
- the stock list cached in React Query and `localStorage` (24 h, checked when restored),
  with live prices never stored.

Market layer additions: read without subscribing, activity counters, tick rate in effect,
offline reason. Tests: Playwright in `e2e/` on its own ports (8180, 8181, 5180, 5181), with
e2e, `@ui` screenshots with axe at two sizes, an `@perf` stress run and a size check. Specs:
`stock-catalog` (new), `stock-list` (new) and four additions to `live-quotes`; 38 tasks;
334 unit tests and 59 e2e tests.

**Gates.**

| Gate | What the user approved |
|---|---|
| Design | `docs/design.md`, the mockup and screenshots (tone from Sarwa's public site, no brand assets) |
| Proposal | Scope and five decisions: REST under `/api`; the list revalidated on every page load (amends 0008); CORS by hand; the list owns subscriptions; a 10 s perf run on a production build |
| Contract | `rest.md` and examples, the package list (TanStack Virtual and Query, the async storage persister instead of the deprecated sync one, Tailwind, shadcn's Base UI set, Playwright, axe), decisions 0013 and 0014 |
| After the first build | Direction from each cell's own shown value; the window counts rows on screen; the e2e dev server gets its own Vite cache folder instead of `--bypass-lock`; the offline-visit scenario matches what a browser can test |
| After the first review | `bad_request` (400) in the contract; the restored cache checked; four nits fixed |
| After the second review | A cache with no valid stock is ignored; the fast-scroll scenario reworded; REST client-error mapping left for the detail feature (0013) |
| Run report | Archive now, hand-measured FPS later |

**Runs.**

| Run | Agents | Result |
|---|---|---|
| `build-feature` 1 | backend ∥ frontend, test-engineer | 24 tasks built; stopped at test-engineer's needs-decision (1 bug, 3 notes) before ticking, committing and reviewing; committed by hand |
| Fixes (subagents) | frontend-agent 3 times, test-engineer 2 times | The four decisions. test-engineer's exact e2e check found a second cause of over-subscription |
| `evaluate-optimize` | 10 | Round 1: 2 blocking findings fixed (blank page when storage is blocked; client errors under `/api` answered 500). Round 2: clean. 2 needs-decision, 12 nits |
| contract-agent, then `build-feature` 2 | contract, backend ∥ frontend, test-engineer, then frontend-agent and test-engineer | 4 tasks built; stopped again on a plain bug (phone tap areas 38 px, not 40) |
| `evaluate-optimize` | 5 | Clean in 1 round; 3 needs-decision (2 the same), 10 nits |
| Fixes (subagents) | frontend-agent, test-engineer | Tasks 3.19 and 4.10; the fast-scroll test passed 30 runs in a row |

Roughly 1.6M agent tokens in the four workflow runs and 0.45M in direct subagents.

**Measured** (decisions 0004, 0007, 0009, 0012, 0013, 0014):

| | Result | Target |
|---|---|---|
| First JavaScript download | 176.1 KB gzipped (94 KB before the list) | ≤ 200 KB |
| Frame work at 5,000 rows, 60 per second (headless) | p95 3.2 to 4.0 ms, max up to 10.7 ms, 0 long animation frames | p95 < 8 ms, none over 50 ms |
| Messages received in that run | 56 to 59 per second | ≥ 50 |
| Server CPU, 1,000 subscriptions at 60 ticks/s | 8.6 % of one core | < 50 % |
| Decoding 1,000 quotes | median 0.47 ms | < 2 ms |
| `GET /api/stocks` | 10 KB at 151 stocks; 386 KB (32 KB gzipped) at 5,000; `304` when unchanged | |
| FPS by hand on the 120 Hz Mac | not measured yet | 110+ |

**What the loop did not catch, and what did.**
- *Over-subscription at the top of the page* (rows 0–27 instead of 0–19). This had two causes:
  the window counted rows under the header, and the first `subscribe` went out before the
  list's offset was measured. Unit tests with mocked layout passed. test-engineer's exact
  e2e check of the frames sent found both.
- *A grey `0.00%` shown with a red arrow.* Found by an e2e test on live data (about 1 run in
  10), then pinned with fixed quotes.
- *`--bypass-lock` for a second Vite dev server* would have shared the cache folder with the
  user's running server on 5173. The orchestrator found that Vite keeps the lock in
  `cacheDir`, and the test server got its own.
- *The design mockup broke `pnpm lint`* (12 errors). Caught by the orchestrator before the build.
- *Phone tap areas under 40 px* (search box 32 px, a chip 28 px). Caught by ui-reviewer. The
  first fix reached 38 px: points on 1 px borders didn't count.

**Course corrections worth noting.**
- The Tests step treats everything test-engineer lists in `needsDecision` as blocking. Twice it
  stopped `build-feature` before ticking, committing and reviewing: once for a plain bug plus
  three documentation notes, and once for a plain bug alone. The orchestrator committed by hand
  and started `evaluate-optimize` itself.
- The commit agent again wrote its own co-author line, despite the fix in `41e6bf1`. The
  message was corrected by hand (`ed3fbd1`).
- In the second review, test-engineer (as reviewer) edited `e2e/stock-list.spec.ts`. The loop
  ended clean and left the edit uncommitted. It was kept, checked and committed with the next
  fixes.
- The orchestrator's mid-run spec wording ("within one screen above and below") contradicted
  the rule that the window keeps its place, and made a test flaky (2 of 7 runs). It was
  reworded. The same test also timed frames when they reached the test process; it now
  times them inside the page.
- frontend-agent skipped task 3.15's unit tests and was sent back to add them.
- This session started in the parent folder, so the project's agents and skills were not
  loaded at first. The first contract-agent ran as a general agent that read its own
  definition. The session moved into the project before the build.
- The servers on 5173 and 8080, started before the session, kept the same process ids
  through every run.

**Follow-ups.**
- The user measures FPS by hand on the 120 Hz Mac and records it in 0009.
- Stock detail feature: settle how client errors map under `/api` once a route takes a
  parameter or a body (0013). Today every client error on an existing route becomes
  `bad_request`, and every framework error is described as an invalid URL.
- Workflows:
  - Split the Tests step's `needsDecision` into "decision for the user" and "bug for a
    builder", and commit the build before stopping.
  - Make the build commit not depend on an LLM keeping the trailer: run git from the script,
    or check the trailer after the commit.
  - Reviewers must not edit, or the loop must commit what they change.
- Left as nits:
  - The perf floor of 50 messages per second has little headroom (56–59 measured).
  - The flash is tested only against a stubbed `Element.animate`.
  - The on-screen range can lag a row while scrolling.
  - The chip says Live while the list is loading.
  - The empty state's dashed border has low contrast.
  - A phone card's name narrows when the first price arrives.
  - One server test failed once ("expected snapshot") and did not fail again in 10 runs.
- Merge `feat/stock-list` into `main` when the user says so.
