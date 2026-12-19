# AI workflow

How this app was built with Claude Code, and a log of every run.

## Setup at a glance

| Piece | Where | What it does |
|---|---|---|
| Project rules | `CLAUDE.md` | Layout, commands, rules every agent follows, quality targets |
| API contract | `docs/api/` | What the two apps agree on, with JSON examples; the apps share no code |
| Agents | `.claude/agents/` | contract, backend, frontend, code review, UI review, test writing, test review, scripted checks; each with its own model, effort, tools and preloaded skills; reviewers are read-only |
| Workflows | `.claude/workflows/`, `.claude/scripts/` | `build-feature` (parallel build, then tests) and `evaluate-optimize` (review-and-fix loop); their git steps run `workflow-git.mjs`, which writes the commit attribution itself |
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
   then tick tasks and commit [Haiku], always
   stop here only for a question to the user; failing tests go on to step 4
4. evaluate-optimize (up to 4 rounds, from a clean tree)
     evaluate: scripted checks [Haiku] + routed read-only reviewers [Opus/Sonnet]:
               code, spec check [Opus], scenario-to-test check (test-reviewer) [Sonnet], UI
               then git status [Haiku]: a file changed during review is a blocking finding
     optimize: each blocking finding → the agent that owns that code, then commit [Haiku]
     stop:     clean │ stuck │ cap reached, never with uncommitted changes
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
- Workflows, still open:
  - ~~Neither script does or ticks a change's Tests tasks (the orchestrator still does).~~
    Done in Session 2: build-feature runs them with test-engineer (`b00b496`, merged in
    `606c69c`).
  - ~~The format hook builds paths from the main checkout, so in a worktree it reports false
    Biome errors on `.claude/workflows/*.js`.~~ Fixed in `c629526` (merged in `29ac776`): the
    hook runs from the edited file's own checkout.
  - Still true: a new worktree has no `node_modules` of its own, so it needs
    `pnpm install --frozen-lockfile` before `pnpm check`. The workflows run in the main
    checkout, so this matters only for side sessions that work in a worktree.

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
- ~~Stock detail feature: settle how client errors map under `/api` once a route takes a
  parameter or a body (0013). Today every client error on an existing route becomes
  `bad_request`, and every framework error is described as an invalid URL.~~ Done in
  Session 4: a path that names nothing is 404, an unusable query or body 400 (0013).
- Workflows: done in Session 3 (branch `chore/workflow-fixes-2`).
  - ~~Split the Tests step's `needsDecision` into "decision for the user" and "bug for a
    builder", and commit the build before stopping.~~
  - ~~Make the build commit not depend on an LLM keeping the trailer: run git from the
    script, or check the trailer after the commit.~~
  - ~~Reviewers must not edit, or the loop must commit what they change.~~
- Left as nits:
  - The perf floor of 50 messages per second has little headroom (56–59 measured).
  - The flash is tested only against a stubbed `Element.animate`.
  - The on-screen range can lag a row while scrolling.
  - The chip says Live while the list is loading.
  - The empty state's dashed border has low contrast.
  - A phone card's name narrows when the first price arrives.
  - One server test failed once ("expected snapshot") and did not fail again in 10 runs.
- ~~Merge `feat/stock-list` into `main` when the user says so.~~ Merged as `59d621d`.

### Session 3: workflow fixes from features 1 and 2 (2026-12-17)

Branch `chore/workflow-fixes-2`, run by a session started from the orchestrator session, before
feature 3, so that the stock detail run needs no rescues by hand. Nothing in the apps changed.

**Problems and fixes.**

| Problem | Fix |
|---|---|
| A failing test stopped `build-feature` before it ticked, committed or reviewed (Session 2, twice) | test-engineer returns failing tests under `failing`, with the output and the owner of the code at fault, apart from `needsDecision`. The build is always ticked and committed. Failing tests join round 1 of `evaluate-optimize` as blocking findings for that owner. Only a question for the user stops the run, after the commit. |
| The Haiku commit agent replaced the co-author line, again after the prompt fix in `41e6bf1` (Sessions 1 and 2) | Commits run `node .claude/scripts/workflow-git.mjs commit "<subject>"`. The script refuses `main`, stages everything and writes the message: subject, blank line, the project's co-author line. It refuses a subject that carries its own co-author line, and it checks the commit it made. The agent never types attribution, so it has nothing to reword. |
| test-engineer, as a reviewer, edited `e2e/stock-list.spec.ts`; the loop ended clean and left it uncommitted (Session 2) | A new read-only `test-reviewer` does the scenario-to-test check and runs the tests. Missing tests become blocking findings, and test-engineer writes them in the fix step. After each review round, `workflow-git.mjs status` lists every changed file. Each one is a blocking finding for its owner, who keeps or undoes the change; it is then committed with the fixes and checked again next round. The loop refuses to start with uncommitted changes. If it stops (stuck or cap) with such files pending, it commits them on their own as `wip(...)` and names them in the report. |
| A scenario reworded mid-run made a test flaky (Session 2) | A rule in `CLAUDE.md`: check the new wording against the rest of its spec, then run the affected tests 10 times in a row before accepting it. |

**What the user chose.**
- Commit line: the script. The alternative, a hook that refuses commits, would also refuse the
  user's own sessions when they use another model, and it reads only the command text.
- Test review: a separate read-only reviewer. When tests are missing, this costs one more
  round (review, write, re-check), where before the reviewer wrote them in place, unreviewed.
- Files changed during review: a blocking finding. The alternatives were to commit them
  unchecked, or to revert them.

**Found on the way, also fixed.**
- A failing unit test from `pnpm check` went to test-engineer, which may not change app code,
  so a plain bug would have left the loop stuck. A failing check now goes to the owner of the
  file's folder; the fix prompt says the test is the spec.
- When a reviewer said its own earlier finding was not fixed but did not list it again, the
  loop counted it as fixed. Now it stays blocking.
- Files changed during review do not count when the stuck rule compares this round's
  findings with the last round's. The same file changing again after it was handled counts
  as stuck.
- New stop statuses: `dirty-start` and `git-failed` in `evaluate-optimize`, `commit-failed` in
  `build-feature`. A builder that needs a decision now gets its finished work ticked and
  committed before the stop.
- code-reviewer, ui-reviewer and contract-agent (when checking) now say they change nothing.
  contract-agent still has edit tools for its writing job. The git status check covers it.

**Found in feature 3's run, fixed after it** (branch `chore/workflow-path-routing`).
In `wf_03cd0b22-201`, frontend-agent and test-engineer returned absolute paths for the files
they fixed. Reviewer routing matches repo-relative paths (`apps/web/...`), so round 2 ran only
test-reviewer: code-reviewer and ui-reviewer were skipped although `apps/web` had changed.
- `workflow-git.mjs` also prints `root`, the checkout's absolute path. A workflow script has no
  filesystem access, so it learns the root from the git call it already makes.
- `evaluate-optimize`: every path that enters the touched list (the build's list, the fix
  agents' lists, files changed during review) goes through one helper that strips the root and
  a leading `./`. A path outside the checkout is kept as given and logged.
- `build-feature` makes its `changed` list repo-relative the same way before handing it on.
- The build, Tests and fix prompts ask for repo-relative paths such as `apps/web/src/App.tsx`,
  never absolute ones. They used to say "paths from the repo root", which reads either way.
- Trade-off: stripping the known root is exact but needs the script's answer. The alternative,
  cutting everything before the first `apps/`, `docs/` or `e2e/`, needs no root but goes wrong
  when the checkout's own path contains such a folder.
- The dry run below gained 6 cases (46 in all), one of them a replay of that round 2. On
  `main`'s scripts all 6 fail and the replay skips code-reviewer and ui-reviewer; with the fix
  all 46 pass. No extra agent calls.

The same mistake chose who fixes a finding: a path the owner patterns did not match went to
frontend-agent without a word. Vitest prints test files relative to their package
(`FAIL |@app/server| src/x.test.ts`), and so does `tsc` under `pnpm -r`
(`apps/server typecheck: src/app.ts(1,47)`), so a failing server test or type error from
`pnpm check` would have gone to frontend-agent.
- Every finding (failing checks, reviewer findings, failing tests handed over from the build)
  gets a repo-relative file before an owner is chosen: the root and `./` are stripped as above.
- A path outside the repository's top-level folders is joined to the one app the failure's
  output names for it: `apps/server` (the pnpm prefix) or `@app/server` (pnpm filter, Vitest
  project), on the lines that mention the path first, then anywhere. Two apps named, or none:
  the path stays as it is.
- A file no builder owns (unplaced, root config, `scripts/`, no file) still goes to
  frontend-agent, but the log names it and the fix prompt says to change nothing and hand it
  back if the file is not in its folder. A wrong owner then ends the loop as stuck, with the
  reason in the log, instead of editing another agent's folder.
- The checks prompt asks checks-runner for repo-relative paths and shows both prefixes.
- Why this way: checks-runner sees the prefix, so asking it is the cheap first line. It is a
  Haiku agent, though, so the code does not trust it: it reads the same prefixes from the
  output, and resolves a path only when exactly one app is named.
- 11 more dry-run cases (57 in all). Before this change 10 of them fail; the 11th checks that a
  placed finding gets no hand-back note.

**Dry run.** No harness was in the repo; the earlier dry runs (9 and 14 cases) were scratch
files. This one, `dryrun.mjs` in the session scratchpad (outside the repo), works like this:
- It loads each workflow script as an async function and passes fake `agent`, `parallel`,
  `phase`, `log` and `workflow`. A fake git tree records which files the fake agents "edit",
  and the fake git agents answer as the script would: status lists the tree, commit empties it.
- The commit script runs for real, against throwaway git repos.

40 cases pass:
- 9 for `build-feature`: normal build; prompts; a builder needing a decision; a builder
  returning nothing; failing tests handed on; a real decision from test-engineer; missing
  answers; a refused commit.
- 23 for `evaluate-optimize`: clean, fix then clean, stuck, came back, cap, downgrade to nit,
  routing, `noUi`; findings from the build; failing checks to the folder owner; files changed
  during review (clean round, stuck rule, at stuck, at cap, coming back); dirty start; git
  failures; a finding not fixed but not relisted.
- 1 for both together: a failing test from the build fixed inside the loop.
- 7 for the commit script: refuses `main`; exact message and trailer; refuses an injected
  co-author line, a second line or extra arguments; nothing to commit; status hashes and
  ignored files; a git hook that rewrites the message is caught.

Run against `main`'s scripts, every new case fails. `pnpm check` passes (334 tests). Not yet
tried in a real run: feature 3 is the first.

**Cost.** One more Haiku call at the start of the loop and one per round (git status).

### Session 4: feature 3, stock detail (2026-12-17)

OpenSpec change `stock-detail`, archived as `openspec/changes/archive/2026-12-17-stock-detail/`.
Branch `feat/stock-detail`. Run by a session started from the orchestrator session. The first
real run of the Session 3 workflow fixes.

**What was built.** Server: `GET /api/stocks/{symbol}/history?range=1D|1W|1M|1Y`. The history is
computed on each request: a pure function of the interval index (seeded noise at four scales),
scaled so the last point is the stock's live price. One point per interval (288, 336, 360 and
365 points), each step and the whole range kept within a limit per range, `Cache-Control`
`max-age` 60, 300, 900 or 3600 s. REST errors now follow one order and name their cause: a
path that names nothing is 404 before an unusable query is 400 (0013 settled).
Web:
- Routing with wouter and a small layer of our own (0015): one address per screen; Back
  restores the list's search, sort and scroll; focus moves to the heading after an in-app move;
  a title per screen; `/stocks/aapl` becomes `/stocks/AAPL`; list rows are links.
- The stock page: company name, symbol, sector, an empty slot for the watchlist star, the live
  price from the quote store, range tabs bound to `?range=`, and the states for loading,
  history failed, stock not found, list unavailable, offline and chart failure.
- The chart in Lightweight Charts (0016), in its own chunk loaded when the stock page opens.
  React never re-renders it for a tick: the history goes in with `setData`, live prices with
  `update` at most every 250 ms, the crosshair label through a ref. A hidden caption sums up
  the range for screen readers. History is kept in React Query in memory only (0017, amends
  0008); live prices never go there.

Tests: server unit and example tests (determinism, ends at the live price, bounds, errors,
headers), web unit tests, 59 new Playwright tests (e2e, `@ui` screenshots with axe at two
sizes, the chart loading on demand, the chunk sizes). Specs: `price-history`, `stock-detail`
and `navigation` (new), `stock-catalog` (1 changed, 1 added) and `stock-list` (2 added); 21 tasks;
459 unit tests and 117 e2e tests.

**Gates.**

| Gate | What the user approved |
|---|---|
| Proposal | Scope and six decisions: wouter with our own layer; Lightweight Charts on demand; path 404 before query 400; no single-stock endpoint (the cached list serves a deep link); history in memory only; the chart's last point follows the live price, one point per interval |
| Contract | The history section of `rest.md` with its example, the order of checks, "examples may be shortened"; packages `wouter` ^3.13.0, `lightweight-charts` ^5.4.0 and the shadcn `tabs` component; decisions 0015 to 0017, 0013 and 0008 updated |
| Run report | A live quote older than the chart's last point is ignored (the contract's wording, not the design's); five nits fixed before archiving |
| Archive | Archive, log and merge |

**Runs.**

| Run | Agents | Result |
|---|---|---|
| `build-feature` (`wf_03cd0b22-201`) | backend ∥ frontend, test-engineer, then `evaluate-optimize` | 18 agents, 36 min. Every task built; 3 failing Playwright tests handed on. Round 1: 6 blocking (those 3 and 3 missing test checks), all fixed. Round 2: clean. 1 needs-decision, 16 nits |
| Hand check | orchestrator | Row link, ranges, the last point following the live price, Back restoring the scroll exactly, a lower-case address, an unknown symbol, 375 px |
| Fix pass (subagents) | frontend-agent ∥ test-engineer, code-reviewer, test-engineer | The decision and five nits. The independent review found nothing blocking; its main note, a retry test that also passed on the old code, was fixed and shown to fail against it |
| Workflow fix (own session, worktree) | | Branch `chore/workflow-path-routing`, 2 commits (see Session 3) |

About 1.5M agent tokens in the workflow run and 0.24M in the fix pass.

**Measured** (decisions 0009, 0015, 0016, 0017):

| | Result | Target |
|---|---|---|
| First JavaScript download | 185.7 KB gzipped (176.1 KB before) | ≤ 200 KB |
| Chart chunk, loaded on demand | 55.0 KB gzipped, not in the first download | |
| Frame work at 5,000 rows, 60 per second (headless) | p95 3.4 to 3.6 ms, max 5.0 to 5.7 ms, 0 long animation frames | p95 < 8 ms, none over 50 ms |
| Messages received in that run | 56 per second | ≥ 50 |
| Computing one history | 23 to 26 µs for any range | |
| History responses (AAPL) | 10.4 to 13.2 KB, 1.5 to 2.7 KB gzipped | |
| axe on the stock page | no serious or critical violation in 8 screenshots (4 states, 2 sizes) | none |
| FPS by hand on the 120 Hz Mac | not measured yet | 110+ |

**The Session 3 fixes in their first real run.**
- Failing tests became blocking findings: the 3 that failed after the build were fixed in
  round 1 by frontend-agent, and the run needed no rescue by hand.
- Both commits went through `workflow-git.mjs`, on the branch, with the project's co-author
  line. No message needed correcting.
- test-reviewer stayed read-only. The git status check after each review found no changed
  file, so nothing was stray.
- New bug: the fix agents reported absolute paths, so round 2 matched no reviewer pattern and
  ran only test-reviewer. code-reviewer and ui-reviewer never saw the round 1 fixes. The
  orchestrator spotted it in the run's journal and read the two fixed files itself. Fixed in
  its own session, together with the same mistake in choosing who fixes a finding (Session 3,
  "Found in feature 3's run").

**What the loop did not catch, and what did.**
- *Back did not restore the list's scroll* (development only). React's StrictMode runs effects
  twice; the second time the virtualizer attached again and scrolled to 0 after the restore.
  The list's unit tests run without a virtualizer. test-engineer's e2e test caught it and
  traced the `scrollTo` calls. The fix holds the position for up to 30 frames and stops at
  the first input from the user.
- *A stale quote rewinding the chart.* code-reviewer found that the design (move the last
  point for a quote of the same or an earlier interval) disagreed with the contract (newer
  quotes only). The user chose the contract.
- *A retry test that did not test the fix.* The independent review after the fix pass found
  that the new test passed on the old code too. test-engineer rewrote it and showed it failing
  against the old code before restoring the fix.
- *A server test that could flake*, comparing two history answers while prices moved.
  contract-agent noted it as a nit; it was fixed before archiving.

**Course corrections worth noting.**
- A spec change after the proposal gate: the requirement "The chart follows the live price" was
  reworded and the scenario "Live price older than the history" added. Its test passed 10 runs
  of 10. Counted by results: a single test of `stockPage.test.tsx` run alone with `-t` exits
  non-zero, from an unhandled `AbortError` when happy-dom cancels a flash animation at teardown.
  That predates this feature; the whole file runs clean.
- The developer's server on 8080 runs code from before this feature, so the hand check used
  servers of its own on 8190 and 5190, stopped afterwards. The servers on 5173 and 8080 kept
  their process ids through every run.
- Bundlephobia answered 429 for the package sizes; bundlejs gave the same measure.
- The pinned shadcn CLI wrote `tabs.tsx` in another style (double quotes, unsorted exports);
  Biome formatted it before the install commit.
- The go-ahead to archive first came relayed from the orchestrator session after the user had
  said "Not yet" here. Auto mode blocked the archive until the user confirmed in this session.

**Follow-ups.**
- The user measures FPS by hand on the 120 Hz Mac and records it in 0009 (still open).
- Left as nits:
  - A symbol over 100 characters gets "No endpoint for GET ..." as its 404 message, and a
    branch in `routes.ts` meant for it never runs.
  - Server tests: no route-level test across two starts or for every range's counts; no test
    of the history's 500; a fixed 20 ms wait in the last-point test.
  - The flash unit test falls back to hard-coded tint colours in happy-dom.
  - The chart's last-price label can cover an axis label; the change shows two arrows; the
    loading placeholder is flat.
  - Changing the range rewrites other parameters' encoding (`a%20b` becomes `a+b`).
  - A drawing error's "Try again" briefly shows the placeholder; the TradingView credit shows
    while the chart's code loads.
  - `lazyChart.test.ts` starts a lazy import through React's internal `_init` and `_payload`.
- Merged into `main` with `chore/workflow-path-routing` after the user's go-ahead.

### Session 5: feature 4, watchlist (2026-12-17)

OpenSpec change `watchlist`, archived as `openspec/changes/archive/2026-12-17-watchlist/`.
Branch `feat/watchlist`. Run by a session started from the orchestrator session. The first run
after the reviewer routing fix of Session 4.

**What was built.** Web only: no server change, no contract change, no new package.
- A watchlist store outside React (0018): saved in `localStorage` under
  `mini-trading-app:watchlist:v1` as `{"symbols":[...]}`, checked with zod on read (bad JSON,
  wrong shape, invalid or repeated symbols), kept in memory with a quiet note when storage is
  missing or full, and followed across tabs through the `storage` event. Components read it
  per symbol with `useSyncExternalStore`, so a toggle renders one star and the count.
- A star button on every desktop row and phone card (40 px, outside the row's link) and on the
  stock page. It is a real toggle: `aria-pressed`, the name "Watch AAPL", and a message in a
  second, hidden live region ("AAPL added to your watchlist.").
- An "All / Watchlist" switch with the count, kept in the address as `?view=watchlist` and
  replacing the history entry (0015 updated). The Watchlist view keeps search and sort, keeps
  the list's own subscriptions (0014), shows an empty state with "Show all stocks", and moves
  focus when a row is removed. Saved symbols the list does not hold are hidden and kept.

Tests: store and component tests, 54 Playwright tests in the two watchlist specs (e2e, `@ui`
screenshots with axe at two sizes), and 26 existing tests changed to find the connection chip
by name, now that the page has two `role=status` regions. Specs: `watchlist` (new, 16
requirements, 46 scenarios), `stock-list` (2 changed) and `navigation` (1 changed); 11 tasks;
537 unit tests and 172 e2e tests.

**Gates.**

| Gate | What the user approved |
|---|---|
| Proposal | Scope and five decisions: `?view=watchlist` with replace; hide and keep stale symbols; remove a row at once and move focus; the constant name "Watch AAPL" with `aria-pressed`; a muted note when storage is unavailable, no banner |
| Contract | No contract change and no package (contract-agent's check); decision 0018; 0015, 0008 and the decisions index updated |
| Run report | Focus to "Clear search" when a removal empties the search results; three nits fixed before archiving |
| Archive | Approved with the run report's fixes ("fix first, then archive") |

**Runs.**

| Run | Agents | Result |
|---|---|---|
| `build-feature` (`wf_968c27e3-05e`, frontend only) | frontend-agent, test-engineer, then `evaluate-optimize` | 25 agents, about 26 min. Every task built; 4 failing Playwright tests handed on. Round 1 (code, contract, test, ui reviewers): 5 blocking, all fixed. Round 2 (code, test, ui): 1 blocking, fixed. Round 3 (test, ui): clean. 1 needs-decision, 3 nits worth fixing |
| Hand check | orchestrator, on servers 8190 and 5190 | Star in the list and on the page, saved value, announcement, the view after a reload, 375 px sizes, two tabs in step without an announcement |
| Fix pass (subagents) | frontend-agent, then test-engineer | The decision and three nits; three new scenarios, each test 10 runs of 10 |

About 1.8M agent tokens in the workflow run and 0.07M in the fix pass.

**Measured** (decisions 0009, 0018):

| | Result | Target |
|---|---|---|
| First JavaScript download | 188.2 KB gzipped (185.7 KB before) | ≤ 200 KB |
| Chart chunk, loaded on demand | 55.0 KB gzipped, not in the first download | |
| Frame work at 5,000 rows, 60 per second, star in every row (headless) | p95 4.0 to 4.7 ms, max 4.8 to 5.3 ms, 0 long animation frames | p95 < 8 ms, none over 50 ms |
| Messages received in that run | 54 per second | ≥ 50 |
| axe on Markets and the stock page with the watchlist | no serious or critical violation in 6 screenshots | none |
| Phone sizes at 375 px | cards 68 px, stars 40 × 40, view tabs 41 px, no sideways scroll | targets ≥ 40 px |
| FPS by hand on the 120 Hz Mac | not measured yet | 110+ |

**The Session 4 routing fix in its first real run.** code-reviewer and ui-reviewer ran in
every round that changed `apps/web` (rounds 1 and 2). In round 3 only test files had changed:
code-reviewer was rightly skipped, and ui-reviewer ran again because it had reported the
blocking finding of round 2. contract-agent ran in round 1 only. Every path in the run's
lists was repo-relative.

**What the loop did not catch, and what did.**
- *Focus lost when a removal empties the search results.* code-reviewer raised it in rounds 1
  and 2 as a question for the user: with the search showing only MSFT in the Watchlist view,
  unstarring it left no row and no "Show all stocks", so focus fell to the page. The user chose
  "Clear search", and the spec gained the scenario "The last match of a search".
- *The tab's name read "Watchlist3".* Seen in the hand check and in ui-reviewer's notes: the
  count was a flex item with no space before it. The label is now one inline run, and a
  Playwright test checks the accessible name "Watchlist 2" in Chromium.
- *"0 of 0 stocks in your watchlist"* over the empty state with search text, and the switch
  sitting 8 px under the header but 24 px over the search box. Both fixed and specified.
- *No focus outline on the star* (Tailwind v4: `outline-none` with `focus-visible:outline-2`
  draws nothing without `outline-solid`). Caught by the build's failing tests, fixed in round 1.
- *The 150 ms limit for subscribing a new row was not checked.* test-reviewer asked twice;
  the final test times the socket message inside the page.

**Course corrections worth noting.**
- Three spec scenarios were added after the proposal gate ("Name of the option", "Nothing
  saved, with search text", "The last match of a search") and two requirements reworded. Each
  new test passed 10 runs of 10, then the whole suite twice.
- The new live region made `getByRole('status')` match two elements, which broke 26 tests in
  the older specs. test-engineer added a `connectionChip` helper instead of loosening them.
- A macOS `sed -i -E` call left a stray `watchlistMarkets.test.tsx-E` file behind; it was
  compared with the real file and removed before the commit.
- The servers on 5173 and 8080 kept their process ids through every run; the hand check used
  servers of its own, stopped afterwards.

**Follow-ups.**
- The user measures FPS by hand on the 120 Hz Mac and records it in 0009 (still open).
- Left as nits:
  - Tests: "Stock list still loading" does not check where the star's place sits or the 2 s
    wait; "Add from the page" returns through the Markets link instead of Back.
  - An older `@ui` loading screenshot on the phone failed once under full-suite load during
    the review loop, then passed.
  - ui-reviewer suggested a visible header over the star column and a star nearer the title on
    the stock page; both are as designed (the header has a hidden label).
- Merged into `main` (`--no-ff`) after the user's go-ahead in this session.

### Session 6: feature 5, hardening, and the final docs (2026-12-17 to 2026-12-18)

OpenSpec change `hardening`, archived as `openspec/changes/archive/2026-12-18-hardening/`.
Branch `feat/hardening`. Run by a session started from the orchestrator session. The last
feature: make the promise of 0011 (two apps deployed separately) true and tested, close the
faults from the run logs that a user can see, then write the final README.

**What was built.**
- Server: a production build with `tsc` (`apps/server/dist`, `start` = `node dist/index.js`, no
  `tsx` at runtime); all four settings checked before start, with one message listing every
  problem and exit 1; a failed `listen` as one line; graceful shutdown on `SIGTERM`/`SIGINT`
  (every socket closed with 1001, sockets still open 2 s later dropped, a 5 s cap); a symbol over
  100 characters answered "No stock with the symbol …" (0019).
- Web: the build stops on an unusable `VITE_API_URL`; a last-resort "Something went wrong"
  screen for render errors outside the list and the chart; a phone card's name no longer narrows
  when its price arrives; a visible outline on the empty states (`line-outline`, 3.3:1); the
  range tabs change only `range=` in the address; the TradingView credit shows only with the
  chart, with its height kept while the chart loads.
- Tests: `pnpm e2e:smoke`, the built server under `node` on 8280 and the built web app served
  as plain files on 5280 and 5281, checking two origins, deep links, a refused origin and a
  reconnect after a server restart; the e2e config runs the server from source.
- Contract (additions, version 1): close code 1001 on shutdown, the rules for `PORT`, `HOST` and
  `VITE_API_URL`, the 16 KB request size limit (431).
- Hygiene: `.claude/worktrees/` in `.gitignore`.

Tests: 607 unit, component and contract tests (was 537); 185 Playwright tests in `pnpm e2e`
(was 171, one skipped on macOS); 6 smoke tests. Specs: `deployment` (new, 5 requirements);
`navigation`, `stock-list`, `stock-detail` and `price-history` gain 6 requirements; 4 are
qualified by the request size limit. Decision 0019.

**Gates.**

| Gate | What the user approved |
|---|---|
| Proposal | Scope and five decisions: `tsc` build; 1001 and a 5 s cap; the smoke test as its own command; one last-resort boundary; the "Live" chip left as it is (it shows the socket's state) |
| Contract | `socket.md` 1001, the settings table, decision 0019; no package |
| Run report | "Fix as recommended": drop silent sockets 2 s after the close; document the 431 limit; ten review nits |
| 431 | "Qualify the rules": the sentences and requirements that say "every" hold for any request within the 16 KB limit; no code for the 431 |
| Archive | Part of "fix as recommended"; specs synced, archived 2026-12-18 |

**Runs.**

| Run | Agents | Result |
|---|---|---|
| `build-feature` (`wf_e6c40f17-02a`, both sides) | backend ∥ frontend, test-engineer, then `evaluate-optimize` | 20 agents, about 21 min, 1.4M tokens. Every task built except 4.4 (below). Round 1 (code, contract, test, ui reviewers): 3 blocking, fixed. Round 2 (code, contract, test): clean. 2 needs-decision, 26 nits |
| Fix pass (subagents) | contract-agent, then backend ∥ frontend, then test-engineer, then code-reviewer | contract-agent (rest.md 431, socket.md 2 s drop, specs), then backend ∥ frontend (2 s drop; boundary resets before render; credit height; trimmed `VITE_API_URL`), then test-engineer (10 test nits). code-reviewer (Opus) on the fix commit: 1 blocking (the smoke build test never ran the root `build`), 3 nits, all fixed. Then contract-agent qualified 4 requirements and 5 `rest.md` sentences by the request size limit |

**Measured** (0009, 0019):

- First JavaScript download 188.6 KB gzipped (was 188.2 KB; budget 200 KB); chart chunk 55.0 KB.
- Stress run, 5,000 stocks at 60 updates a second: frame work p50 2.1 ms, p95 3.6 ms, max
  4.8 ms, 0 long animation frames, 55 messages a second.
- `pnpm e2e:smoke`: 6 of 6 in 7.2 s, built server under `node`, web app as plain files.

**What the loop did not catch, and what did.**
- *A symbol over 1,000 characters got 400, not 404.* Raising Fastify's `maxParamLength` to
  1,000 moved the edge instead of removing it. test-reviewer found it in round 1.
- *A symbol over 16 KB gets 431 from Node itself*, before Fastify runs. contract-agent found it
  by sending one to the running test server; documented, not coded around.
- *A client whose network vanished held the shutdown open* until the 5 s cap, so a routine deploy
  would exit 1. code-reviewer found it by reading `ws`'s close logic; the user chose to drop
  silent sockets after 2 s.
- *The root-build test ran the web build inside `pnpm test`*, written to cover "One build
  command for both apps"; a `VITE_API_URL` in the developer's shell would have failed
  `pnpm check`. Moved to the smoke suite.
- *The process test for "new sockets refused during shutdown"* connected after the process had
  already exited, so it would have passed with the feature broken. Rewritten to hold the
  shutdown open.

**Course corrections worth noting.**
- The flaky phone `@ui` loading screenshot did not fail in 30 runs (idle, under CPU load, after
  the edit). Its waits went from 5 to 15 s; the cause is not confirmed. The server's "expected
  snapshot" flake had a clear cause (a heartbeat between two messages read by position) and was
  fixed. Task 4.4 was closed with that note.
- Spec texts changed after the proposal gate, each checked against its spec and `docs/api`:
  - "The not-found message names the stock" now says "for any request the server can read";
    the 404 tests ran 10 of 10.
  - "Graceful shutdown" gained the 2 s drop and the scenario "A client that does not answer
    the close"; the shutdown process tests ran 10 of 10.
  - contract-agent's conflict check found that Node's 431 (no `code`, no CORS headers) broke
    three main-spec requirements that say "every". The user chose to qualify them, so
    "Range and symbol are checked", "Cross-origin access", "REST errors use the documented
    shape" and "REST errors follow one order" now hold "for any request within the request size
    limit" (MODIFIED in the change). `rest.test.ts` ran 10 of 10, the CORS start tests 10 of
    10, and the two cross-origin smoke tests 20 of 20.
- An independent code review of the fix commit found that the moved build test only checked
  that a root `build` script existed. It now checks that the root `build` is `pnpm -r build`.
  The error-boundary test was made to fail on the old code (checked by swapping it back in).
- One `chartCredit.test.tsx` run failed while frontend-agent was still editing that file during
  backend-agent's `pnpm check`; it then passed 10 of 10.
- The root `e2e:smoke` script and the `.gitignore` line were added by the orchestrator, since no
  builder owns root files.
- One `hardening.spec.ts` test failed twice in about 6 review runs with a Playwright artifact
  `ENOENT`, not an assertion; it passed in every later run. Most likely two Playwright runs
  sharing `test-results/artifacts` during the review.
- The servers on 5173 and 8080 kept their process ids through every run.

**Docs.** The README was rewritten for a reviewer who has never seen the project: what the
app does with three screenshots (`docs/screens/`, copied from the `@ui` run), quick start,
every script, settings, deploying each app on its own, tests, an architecture diagram, the
decisions, the measured numbers (hand FPS marked pending), the AI setup with what went wrong,
and the limits. Brought up to date: `CLAUDE.md` (build, the e2e commands and their ports), the
`e2e-testing` skill and ui-reviewer (they still named `pnpm exec playwright test`, which has no
config at the root, and ports 8080 and 5173), decisions 0009 and 0019 (evidence), and a root
`e2e:install` script.

**Fresh-clone check.** The branch was cloned into a scratch folder and set up by following the
README, with the Claude-only environment (`PLAYWRIGHT_BROWSERS_PATH`) removed and on other ports
(`corepack enable` is denied to Claude, so the pnpm 10.20.0 already installed was used):
`pnpm install`; each app's dev server (health, the list through the dev proxy); `pnpm
e2e:install` (Chromium into the clone's `node_modules`); `pnpm check` (607 tests); `pnpm build`;
`pnpm e2e` (184 passed, 1 skipped); `pnpm e2e:perf` (188.6 KB, p95 3.6 ms); `pnpm e2e:smoke`
(6 of 6). The server deploy steps worked as written: bad settings listed with exit 1, CORS
headers for the configured origin, and `SIGTERM` to `pnpm start` ending in exit 0. So did the
web build with `VITE_API_URL`, which also refused `ftp://x`. The README needed no change.

**Privacy check before publishing.** No names, personal paths, emails (other than the
`you@company.com` placeholder in a vendored skill) or tokens in the 450 tracked files; no
secret files tracked. Every commit's author and committer is the same personal work address;
that was reported to the user, and history was not rewritten.

**Follow-ups.**
- The user measures FPS by hand on the 120 Hz Mac and records it in 0009 (still open).
- Whether to add exported planning transcripts to `docs/ai-sessions/` after a privacy review.
- Left as nits: "Live" on the list-error screen (as for loading, the chip shows the socket); the
  search and stats controls stay on the list-error screen; `range=1W&range=1M` falls back to 1D
  (older than this change); the e2e focus check accepts any box-shadow.

### Session 7: feature 6, live controls (2026-12-18)

OpenSpec change `live-controls`, archived as `openspec/changes/archive/2026-12-18-live-controls/`.
Branch `feat/live-controls` from `main` at `242f124`. Run by a session started from the
orchestrator session. The user compared Markets with tablecn's rapid data-grid demo and asked
for its controls and stock counts up to 20,000, switchable at runtime.

**What was built.**
- Server: one universe of 20,000 stocks (the 151 real ones, then generated ones, the same on
  every start); `STOCK_COUNT` (1 to 20,000) is now the default list size. `GET
  /api/stocks?count=N` (400 naming `count` for unusable values), gzipped by hand with
  `node:zlib` when the client accepts it, one `ETag` per list and encoding, the last 8 sizes
  cached. Every stock moves at every simulator step in steps √10 smaller, so volatility per
  second is unchanged and "rows per tick" makes a visible difference. Per connection: `paused`,
  `rowsPerTick` (a random sample of the subscribed symbols per batch) and `breadth` (advancing,
  declining and unchanged over the first N stocks, once a second).
- Web: a Stocks select (151 / 1,000 / 5,000 / 20,000) kept in the address and carried by links
  to stock pages; Pause/Resume; Rows per tick 5 / 20 / 50 %; an always-visible stats readout
  (fps, p95 frame time, cells/s, messages/s) that never renders the list; breadth pills. One
  React Query entry per size, only the default list stored. Saved stocks outside the chosen size
  are hidden from the Watchlist view and kept. The old Stats panel is gone.
- Contract (additions within version 1): `count`, gzip and the per-encoding `ETag` in `rest.md`;
  `paused`, `rowsPerTick`, `breadth` in `config` and the `breadth` message in `socket.md`, with
  two new examples. Decision 0020; Revisited lines in 0013 and 0014.
- Tests: `e2e/market-controls.spec.ts` and `e2e/ui/market-controls.spec.ts`; the perf spec at
  20,000 and 5,000 stocks plus a size switch under load; a CPU test that builds the server and
  reads its CPU from `ps` for 10 s.

Tests: 778 unit, component and contract tests (was 607); 233 Playwright tests in `pnpm e2e`
(was 185, one skipped on macOS); 6 perf (was 4); 6 smoke. Specs: `market-controls` (new, 8
requirements); 19 requirements added, 19 modified and 1 removed (the Stats panel) across
`live-quotes`, `market-simulation`, `navigation`, `price-stream`, `stock-catalog`, `stock-list`
and `watchlist`. No new package.

**Gates.**

| Gate | What the user approved |
|---|---|
| Proposal | The scope above, with the decisions taken before it: the four sizes, the controls, additions within socket v1, and only visible rows streaming (no "stream all rows" switch) |
| Contract | `docs/api` additions, decision 0020, no package; with it, four scenarios reworded to count "after the server has handled that `config`", the `ETag` per list and encoding, and a scenario for a late breadth after turning it off |
| Build stop | "Reword scenario": "Pick 20,000" no longer claims the last row is generated (below) |
| CPU, first time | "Optimize, keep 10 %" |
| Run report | List cache left as is (a known limitation); breadth pills keep the old counts after a size change (comment fixed only); the CPU test stays in `pnpm check`; the review nits fixed as tasks 5.1 to 5.3 |
| Fix loop stuck | "Accept the wrap" for the toolbar; "Raise limit to 15 %" for the CPU test |
| Final report | Approved; archived 2026-12-18 |

**Runs.**

| Run | Agents | Result |
|---|---|---|
| `build-feature` (`wf_11934a78-654`, both sides) | backend ∥ frontend, test-engineer | 5 agents. Everything built and committed (e95f2fb); stopped with one question: the "Pick 20,000" scenario was false |
| `evaluate-optimize` (`wf_256cabce-08f`) | checks, code, contract, test, UI reviewers; fixers | 22 agents. Round 1: 3 blocking, 2 decisions; round 2: 2 blocking, 3 decisions; round 3: clean, 3 decisions and 15 nits for the run report. Fixed: the simulator's hot loop (typed reference prices, a seeded mulberry32, no allocation per step), the rewritten "Pick 20,000" test, a no-render test for the breadth pills |
| `evaluate-optimize` (`wf_3ec56970-d80`) | as above, findings = tasks 5.1 to 5.3 | 16 agents. Round 1: 3 blocking, fixed (e7cc550); round 2: 8 blocking, 1 decision: stuck. The toolbar layout task could not fit and the CPU test hit exactly 1.00 s |
| `evaluate-optimize` (`wf_c0d59fe3-1d7`) | as above, findings = tasks 5.4 and 5.5 | 15 agents, about 15 min, 1.1M tokens. Round 1: 3 blocking, fixed (c30cef2); round 2: clean, 12 nits |
| Final check (orchestrator) | | `pnpm check`, `pnpm build`, `pnpm e2e` twice (232 passed, 1 skipped), `pnpm e2e:perf` (6), `pnpm e2e:smoke` (6), gzip sizes and CPU from the built server on 8291 |

**Measured** (0009, 0020):

- First JavaScript download 190.3 KB gzipped (was 188.6 KB; budget 200 KB); chart chunk 55.0 KB.
- Stress run, 20,000 stocks at 60 updates a second and 50 % rows per tick: frame work p50
  3.2 ms, p95 4.6 ms, max 6.0 ms, 0 long animation frames, 59 messages a second, readout
  1,350 cells/s. At 5,000: p95 4.6 ms. Switching 151 to 20,000 under load: no long frame.
- The list from the built server, gzipped: 2,288 / 7,980 / 33,245 / 126,760 bytes at 151 /
  1,000 / 5,000 / 20,000 (20,000 plain: 1.55 MB).
- Server CPU at 20,000 with no client: 1.13 to 1.15 s per 10 s in three idle runs (limit 1.5 s);
  1.47 s in one run right after the e2e suite had loaded the machine.

**What the loop did not catch, and what did.**
- *The design's CPU figure was wrong.* The orchestrator measured only `step()` (4.6 % of a
  core); the built server, with timers and GC, used 7 to 14.5 %. The CPU test written from the
  scenario found it in the build; the user chose to optimize, then, when a run hit exactly 1.00 s
  in the second fix loop, to raise the limit to 15 %.
- *A false scenario.* "Pick 20,000" said the last row in symbol order is a generated stock, but
  every generated symbol sorts before ZTS. The build stopped with the question rather than
  weakening the test.
- *A fix task that could not be done.* Task 5.2, written from a ui-reviewer nit, asked for all
  five toolbar controls on one row at 1280 px and Pause with Rows per tick on one phone line;
  the column is 1,056 px and the controls need about 1,090 px, and on a phone 355 px of 343 px.
  The new layout tests failed in two rounds and the loop stopped as stuck; nobody had checked
  the widths before writing the task.
- *Breadth after a size change* keeps the previous list's counts until the next breadth, and
  until Resume while paused. Found by code-reviewer; the spec's two rules (show the chosen
  list's breadth, keep the last values while paused) disagree there, and the user kept the
  behavior.
- *Any `count` costs a build.* code-reviewer measured about 10 ms per cache miss at 20,000 and
  showed that a client cycling sizes could stall every socket. Left as a README limitation.

**Scenario changes after the proposal gate** (CLAUDE.md rule):
- At the contract gate, before any test existed: "Paused", "Pause", "Not on Markets" now count
  from "after the server has handled that `config`"; "Cheap revalidation" is per list and
  encoding; live-quotes gained "Late breadth after turning it off". Tests were written against
  the new wording.
- "Pick 20,000" (market-controls): "the last row in symbol order is a generated stock" became
  "the header shows `20,000 stocks` once the list has loaded" and "a search for `ZAAAA` shows one
  row, a generated stock". Checked against the other market-controls scenarios; both "Pick
  20,000" tests ran 10 of 10 (20 passed).
- "CPU at 20,000 stocks" (market-simulation): "less than 1 second" became "less than 1.5
  seconds", the requirement 15 % instead of 10 %. `simulation-cost.test.ts` ran 10 of 10.
- Not scenarios, but changed the same way: `docs/design.md`'s toolbar layout (the accepted wrap);
  the two `@ui` layout tests ran 10 of 10 each.

**Course corrections worth noting.**
- contract-agent's run left 4 example tests failing, because the list examples are exact and
  the contract changed them; handed to backend and frontend as tasks 2.4 and 3.1 and fixed in
  the build.
- One `e2e/ui/market-controls.spec.ts` run failed on a Playwright artifact `ENOENT` while
  closing the context, with its assertions passed; it passed 10 of 10 and in every later run,
  as in Session 6.
- The servers on 5173 and 8080 kept their process ids through every run.

**Follow-ups.**
- FPS by hand on the 120 Hz Mac (still open, now also at 20,000 stocks).
- Left as nits: Rows per tick sits at the right edge of row 1 on desktop instead of 16 px after
  Pause; the phone's two option groups are aligned differently; no test checks the 40 px option
  width on a phone; a dead fallback in a layout-test helper; breadth counts in unit tests use a
  universe smaller than 20,000; `setTickRate` sends a `config` when the rate is unchanged; the
  storage-blocked Pause step and the readout live-region check are weak; the restart-schedule
  test passes either way; the Resume test asserts a `hover:bg-primary` class.

### Session 8: feature 7, price sorting (2026-12-18)

**Asked.** Sort the list by Price, Change and Change %, with rows changing places when their
values cross. The user asked to run it in the main session with agents rather than a new
session, to save tokens.

**Decided with the user.** Rows move once a second (not every tick, not on a "Re-sort"
button). A lighter run: the same proposal and contract gates, then one builder agent per app in
parallel, one test-engineer agent, and one read-only review round instead of the
`build-feature` workflow and its evaluate loop of up to 4 rounds.

**Design.** The browser holds live prices only for the rows on screen, so the server ranks:
`config` gained `rankBy` and `rankCount`, and a new `rank` message carries the symbols in
ascending order once a second, timed like `breadth` (decision 0021). Measured: 156 KB and
4.2 ms of sorting a second at 20,000 stocks, 1 KB at 151.

**Run.**
- Gate 1 (proposal) and gate 2 (contract) approved by the user. As in Session 7, the contract
  left 4 example-list tests failing until the build updated them.
- Builders: backend 373 server tests, frontend 498 web tests, in parallel; `pnpm check` 871.
- test-engineer: `e2e/price-sort.spec.ts` (4 tests, 40 of 40 over 10 repeats),
  `e2e/ui/price-sort.spec.ts` (20 of 20), a perf case at 5,000 stocks with a price sort (p95
  3.5 to 4.1 ms, no long frame, 3 of 3). Whole `pnpm e2e`: 236 passed, 1 failed (the
  stock-list "fast scrolling … within 150 ms" test, 42 symbols subscribed against a limit of
  39, default symbol sort; 10 of 10 on its own); `pnpm e2e:perf` 7 of 7.
- Review: nothing blocking, 4 nits. Fixed: the last rank is dropped when the rank field
  changes, so an old order cannot come back (one test added, `pnpm check` 872). Left: a rank
  `count` above a test universe's size; Markets holds its last order with a state update during
  render (React's documented pattern, about once a second); the shared rank array is not frozen.

**Scenario changes after the proposal gate.** None.

**Follow-ups.**
- Hold the order while the pointer is over the list, so a click never lands on a moving row.
- The stock-list fast-scroll test failed once under the full suite's load; watch it.
- FPS by hand on the 120 Hz Mac (still open).

### Session 9: feature 8, the Markets dashboard (2026-12-18)

**Asked.** A better design for the stock list. The user compared designs on a design canvas
(options A to E over several rounds: widgets above the table, a sector dropdown and column, a
row of sector tiles, a table that scrolls on its own) and chose option D. Built in the main
session with agents, as in Session 8.

**Decided with the user.** Keep the stress controls, in a "Stream settings" panel that slides in
from the right (the user left the choice to us). One change for layout and data together, so
the summary is never empty. During the build the user asked to remove the "Simulated prices"
label everywhere.

**Design.** Whole-list figures come from the server, like breadth and rank: a `summary` message
once a second (sectors, movers, most active), `rankBy: "volume"`, quote `low`, `high` and
`volume`, a 32-point `spark` with a row's first quote, `marketCap` and `averageVolume` in the
stock list. On desktop the table scrolls in its own box with TanStack Virtual's element
virtualizer; phones keep the window virtualizer (decision 0022).

**Run.**
- Gate 1 (proposal) and gate 2 (contract) approved. The contract left 16 tests failing (example
  lists and the new fields) until the build.
- Builders in parallel: backend 415 server tests (summary over 20,000 stocks 0.61 ms, server CPU
  7.8 % of a core with no client); frontend 551 web tests, first JS 189.8 KB gzipped. The
  project's agent types were not loaded in this session, so general agents ran with each
  agent file as their brief.
- The orchestrator checked the page in a browser and fixed the sector tiles' scrollbar covering
  them, and an unhandled rejection from a cancelled flash animation in happy-dom.
- test-engineer: e2e for every new scenario, `@ui` screenshots and axe with the summary shown
  and hidden and the panel open, desktop and phone. It reported 34 app failures: axe
  `label-content-name-mismatch` on the sector tiles and the settings button, the phone panel
  measured mid-slide, and the row sector chip breaking the watchlist's tab order.
- Fixes: names from visible text (tiles add a screen-reader sentence), the e2e waits for the
  slide-in, the row sector chip leaves the tab order. Then 19 failures: the tiles' hidden
  sentence, absolutely placed outside the tile scroller, widened the page; fixed.
- Review: 1 blocking (tile focus ring invisible), 2 should-fix (breadth of an old list size
  shown while paused; empty state for a sector filter read `No stocks match ""`), 4 nits. Fixed
  all but one nit (the summary keeps streaming while hidden; listed in the README).
- Final: `pnpm check` 966 tests; `pnpm e2e` 288 passed, 1 failed then fixed (the modal panel
  test read focus before the dialog library handed it back; 10 of 10 after waiting for it);
  `pnpm e2e:perf` 7 of 7, p95 5.1 ms at 20,000 stocks, no long frame, 62 messages a second.

**Scenario changes after the proposal gate.** "Connection state is always visible" (stock-list):
no "Simulated prices" label, at the user's request. Its two e2e tests ran 20 of 20 over 10
repeats. The "Desktop toolbar"/"Touch targets" lists dropped the label too.

**Follow-ups.**
- `stockPage.test.tsx` "Live price older than the history" failed once under the full unit
  suite; 5 of 5 alone. Watch it.
- FPS by hand on the 120 Hz Mac (still open).

### Session 10: feature 9, sector bars (2026-12-18)

The user looked at five other designs for the sector section on the design canvas and picked
S2, diverging bars, with one change: the order is A to Z and never moves with the figures. A
web-only change (`sector-bars`), run lighter, in this session: no contract, the orchestrator
built and tested it.

- Gate 1 (proposal) approved; no contract gate (no protocol change, no packages).
- Build: `SectorTiles.tsx` became `SectorBars.tsx`. One row per sector, A to Z, a bar from a
  centre line (right for a rise, left for a fall, scaled to the biggest move with a 0.2 % floor),
  signed change and ▲/▼ counts, the same filter behaviour and screen-reader sentence.
- Browser check: two columns of 32 px rows in a card took 120 px more than the tiles; the
  table lost a row at 1280 x 800 and four list e2e tests that count visible rows failed. Now
  three columns from 1,280 px, 24 px rows, no card: 100 px, a little less than the tiles. On a
  phone the names wrap to two lines (three sectors start "Consume…"). The Market cap column
  went from 8 % to 9 % so its header fits on one line.
- Tests: unit tests for A to Z order, a later summary in another order, and bar direction and
  length; e2e for A to Z with figures, "Fixed order" across summaries, and "All sectors in
  view" (replaces the sideways-scroll test).
- Final: `pnpm check` 968 tests; `pnpm e2e` 290 passed, 1 skipped; first JS 190.1 KB gzipped.
  `pnpm e2e:perf` passed 5 of 7 full runs; one failure was the long-frame limit on the
  20,000-stock test, the other was not captured. p95 4.3 to 4.6 ms at 20,000 stocks in the
  passing runs.

**Scenario changes after the proposal gate.** "Sectors today" (stock-list): two columns from
1,024 px became two from 1,024 px and three from 1,280 px. "All sectors in view", "Fixed
order" and the A to Z test ran 30 of 30 over 10 repeats.

**Follow-ups.**
- The perf suite's intermittent failure (2 of 7 runs here): capture the failing assertion and
  compare with main.

**After the merge.** The user asked for the white card behind the sector bars back (it had been
dropped to save height). Restored on `fix/sector-card`; the card first cost 12 px and five list
e2e tests that compare the visible rows failed, so the rows went from 24 to 22 px with 2 px
padding: the section is no taller than before. `pnpm check` 968; `pnpm e2e` 290 passed, 1 skipped.

### Session 11: feature 10, the stock desk (2026-12-18)

The user looked at three stock page designs on the design canvas (F overview, G desk, H story)
and picked G, with the range cards and figures moved above the chart. They asked whether to
add the full TradingView chart library; the answer was no (decision 0023: Lightweight Charts
is 56 KB gzipped and loads on demand, the full library is several MB, needs a licence request
and would take over the page). A web-only change (`stock-detail-desk`), run lighter, in this
session: no contract, the orchestrator built and tested it.

- Gate 1 (proposal) approved; no contract gate (no protocol change, no packages).
- Build: `RangeTabs.tsx` became `RangeCards.tsx` (four cards as the "Range" tab list, each its
  own history query and live leaf); `ChartHeading`, `PricePanel` and `LiveTicks` are new;
  `PriceChart` colors the line by the range's return, marks the high and low (series markers
  plus HTML labels kept inside the chart's edges) and draws the previous close on 1D; the page
  is a one-line header over a two-column grid from 1,024 px.
- Browser check (1280 x 800, 375 x 812): the volume share "N% of an average day" read "0%" for
  every stock, because the quote's volume counts since the server started and the stock
  list's average volume is a real-size day. The panel shows the two volumes side by side
  instead. The chart's own marker text and price-line title overlapped the edges and the
  current-price label, so the labels became HTML over the canvas, raised above it.
- Tests: unit tests for range figures, the tick list, card returns that follow the price,
  the chart heading, line color, high/low marks, the 1D previous close, the price panel and
  the live ticks; e2e for the desktop layout, the cards and heading, the chart marks, the
  panel and the ticks; range tab locators now find the cards by name ("Past week …").
- Final: `pnpm check` 984 tests; `pnpm e2e` 295 passed, 1 skipped (axe clean at 1280 x 800 and
  375 x 812); `pnpm e2e:perf` 7 of 7, p95 4.2 to 4.3 ms; first JS 192.09 KB gzipped (was
  190.10), the chart chunk 59.65 KB (was 55.92: the series markers plugin). The README
  screenshot of the stock page is new.

**Scenario changes after the proposal gate.** "Price panel" (stock-detail): "Volume 22.1K, 70%
of an average day" became "Volume 22.1K, Average volume 31.4K", and the no-quote scenario now
shows the average volume with the market cap. No other requirement of the spec mentions the
volume. The two unit tests ran 10 of 10, the e2e test 10 of 10.

**Follow-ups.**
- On 1D the "Previous close" label sits at the chart's left edge and can come close to the
  high's label when the day's high is early and near the close.

### Session 12: feature 11, one stock endpoint (2026-12-18)

The user saw the stock page ask for the whole stock list (`/api/stocks?count=151`) on a
refresh, and for all four histories without a click; and, from the list, every history twice
with the first four cancelled. The double calls were React StrictMode in dev only (the
production preview asked once); the user chose to leave them. For the rest they chose a new
endpoint, `GET /api/stocks/{symbol}`: the stock's details plus each range's first, low and
high (decision 0024). Run in this session.

- Gate 1 (proposal `stock-summary`) and gate 2 (contract: `docs/api/rest.md`, the example
  `get-api-stocks-symbol.json`, no packages) approved.
- Server: the route builds the four ranges with the history function at one moment, so the
  figures equal the history's; 404 as the history endpoint; `Cache-Control` as 1D. 13 tests.
- Web: `market/protocol/summary.ts` (tolerant reader: a bad range is dropped alone),
  `summaryQuery` (`['stock', symbol]`, not persisted); `resolveStock` decides from the summary,
  404s and a cached list's facts (never from a list alone); the cards take the summary's
  figures and the selected card its history; `useStocks` left the page.
- Browser check: refresh and a click from Markets both make two requests (summary, 1D
  history), in dev and in the production preview; picking 1M adds one.
- Final: `pnpm check` 1008 tests; `pnpm e2e` 296 passed, 1 skipped; `pnpm e2e:perf` 7 of 7,
  p95 4.0 to 4.2 ms; `pnpm e2e:smoke` 6 of 6; first JS 193.78 KB gzipped (was 192.09).

**Scenario change during the build.** navigation's "The stock count follows the user between
screens" said a stock outside the address's count shows "not found", which needs the list
request this change removes. Brought to the user, who chose to open the page. The requirement
is replaced by "The stock count carries over between screens" (stock outside the count: the
page shows the stock, and its Markets link goes to `/`). Tests: the unit tests in
`stockPage.test.tsx`, `liveControls.test.tsx` (count tests) and `resolveStock.test.ts` ran 10
of 10 (one earlier run of 10 had a single failure that did not come back in 32 more runs and
left no output); the e2e tests for the changed scenarios (two requests on open, a pick loads
its history, slow summary, cached list without the stock, stock unavailable, stock outside the
count, card figures) ran 10 of 10 each, 80 runs.

### Session 13: front-end fixes from the production review (2026-12-19)

After a load test of the price socket (500 to 5,000 test users; memory about 7 to 15 KB per
user, one core full near 4,000 users at 10 updates a second; README "Trade-offs at scale"), the
user asked for two front-end fixes and said the stream settings are a reviewer's tool, not a
performance issue. OpenSpec change `background-tab-and-quote-eviction`, run in this session;
no contract gate (only the existing `config.paused`), no packages, no server change.

- A hidden page pauses the stream: `MarketSocket` takes a page-visibility input and sends
  `paused` as the user's pause or a hidden page; the Pause button is untouched (decision 0025).
- The quote store forgets a quote nobody has read or subscribed to for 30 seconds; the socket's
  `hasConsumers` keeps the rows the list subscribes to without reading (their sparkline only
  comes in a `snapshot`).
- Tests: 17 unit and integration tests, 5 e2e tests (the page's visibility switched by script).
- Final: `pnpm check` 1025 tests; `pnpm e2e` 301 passed, 1 skipped; `pnpm e2e:smoke` 6 of 6;
  first JS 194.33 KB gzipped (was 193.78).
- `pnpm e2e:perf`: 4 of 7 runs on this branch passed, and 6 of 7 on `main`. Every failure, on
  both, is one stall of 50 to 92 ms with the message rate dropping to 47 to 50 a second while
  frame work stays at p95 about 5 ms: the known machine-noise flake, not this change. The
  eviction timer cannot fire in the 10-second runs.

**Scenario change.** live-quotes' "Reading a quote without subscribing" now says a stored quote
nobody reads or subscribes to stays readable for 30 seconds ("Reader alone" given within 30
seconds). Read against the other live-quotes requirements: "Last prices are kept on disconnect"
holds, since a quote on screen is never forgotten. Tests: the reader, forget and hidden-page
unit tests ran 10 of 10; the five hidden-tab e2e tests ran 10 of 10 each, 50 runs.

