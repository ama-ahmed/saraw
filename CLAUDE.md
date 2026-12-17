# Mini Trading App

A small trading app built for the Sarwa take-home: a live stock list over a socket, a stock
detail page with a history chart, and a watchlist. Prices are simulated.

## Layout

- `apps/server`: Node + Fastify. Simulates prices, serves REST and the price socket.
- `apps/web`: Vite + React 19 + TypeScript. The UI.
- `docs/api`: the written contract between the two apps: documents plus one JSON example per
  request, response and message. The apps are deployed separately and share **no code**;
  each keeps its own types (`apps/server/src/protocol/`, `apps/web/src/market/protocol/`).
- `openspec/`: specs and changes. Every feature starts as an OpenSpec change.
- `docs/decisions/`: one note per decision, with the trade-offs. `docs/ai-workflow.md`: run log.

## Commands

- `pnpm dev` runs server (8080) and web (5173). `pnpm check` runs lint, the app boundary
  check (no app imports another app), typecheck and tests. `pnpm build` builds both apps; the
  server's `dist/` runs with plain `node` (`pnpm --filter @app/server start`).
- `pnpm e2e` (end-to-end and `@ui`), `pnpm e2e:perf` and `pnpm e2e:smoke` (the built apps on
  two origins) start their own servers on 8180/8181/5180/5181 and 8280/5280/5281. Never start
  anything on 8080 or 5173: the user's `pnpm dev` may hold them. `pnpm e2e:install` puts
  Chromium in `node_modules`.
- `pnpm -s openspec <args>` runs the OpenSpec CLI. The skills say `openspec ...`; always use
  this form instead, because the CLI is a local dev dependency, not a global one.
- `pnpm --filter @app/web exec shadcn <args>` runs the shadcn CLI (pinned). Never `shadcn@latest`.

## Rules for every agent

1. **Contract first, no shared code.** Never change a socket message or REST endpoint
   before `docs/api` documents it (read `docs/api/README.md`). Each app writes its own types
   from the document and validates what it receives at the boundary. Never import from the
   other app or create a shared package. Within a protocol version, only add.
2. **Stay in your folder.** backend-agent edits `apps/server`, frontend-agent edits
   `apps/web`, contract-agent edits `docs/api` and `openspec/`, test-engineer edits test
   files and `e2e/`. Reviewers edit nothing: the evaluate loop checks `git status` after
   every review and turns any change into a finding.
3. **No new packages without approval.** Packages for a feature are listed in its OpenSpec
   design and installed when the user approves the contract. Builders never run `pnpm add`.
4. **Everything stays in this project.** No global installs (`-g`, `--global`, `brew`,
   `curl | sh`). Install skills only with `pnpm skills add <repo> --skill <name> -a claude-code`
   and only after the user approves. A hook blocks global installs.
5. **Use only the skills in `.claude/skills/`.** Skills synced from a personal claude.ai
   account are not part of this project.
6. **Live prices never go into React Query** or into component state of a parent list.
   Read the `live-data-ui` skill before touching anything that renders prices.
7. **Write a decision note** (`decision-record` skill) whenever you choose between real
   alternatives: a library, a protocol shape, a performance trade-off.
8. **Done means `pnpm check` passes.** Builders are stopped from finishing while typecheck fails.

## How work flows

Each feature is one OpenSpec change. The orchestrator (main session) runs it:

1. `/openspec-propose` writes the proposal, design, tasks and spec scenarios. User approves.
2. contract-agent writes the contract in `docs/api` (documents and examples) and lists new
   packages. User approves; packages installed.
3. The `build-feature` workflow runs backend-agent and frontend-agent in parallel, then
   test-engineer on the Tests tasks, then the `evaluate-optimize` loop (see
   `.claude/workflows/`). A failing test becomes a blocking finding for the loop; only a
   question for the user stops the run, after the build is committed. Workflow commits go
   through `.claude/scripts/workflow-git.mjs`, which refuses `main` and writes the co-author
   line itself. Nothing is pushed.
4. The user reviews the run report and approves.
5. `/openspec-archive-change`, merge to `main`, run summary added to `docs/ai-workflow.md`.

`build-feature` replaces `/openspec-apply-change`: do not use apply-change directly.

### Changing a spec scenario during a run

Tests are written against the scenarios, so a reworded scenario can quietly break a test that
passed (in feature 2, a new wording contradicted another rule of the same spec and its test
failed 2 runs in 7). Before you accept a scenario change made after the proposal gate:

1. Read it against every other requirement and scenario of that spec. Bring a conflict to
   the user instead of picking a side.
2. Have test-engineer update the tests that check it, and name them.
3. Run those tests 10 times in a row, and accept the change only if all 10 pass. One failure
   means the wording or the test is wrong: fix it, then run the 10 again.
   - Playwright: `pnpm e2e <spec> -g "<test>" --repeat-each=10 --workers=1`
   - Vitest: `for i in $(seq 10); do pnpm exec vitest run <file> -t "<test>" || break; done`
4. Log the change and the run count in `docs/ai-workflow.md`.

## Quality targets (blocking in the evaluate loop)

- Stock list with 5,000 rows at 60 ticks/s: at least 110 FPS on the user's 120 Hz Mac,
  checked by hand. Automated proxy in headless Chromium: p95 frame work under 8 ms and no
  long animation frame over 50 ms during a 10 s run.
- First JavaScript download at most 200 KB gzipped (the chart loads on demand).
- Zero serious or critical axe accessibility violations.
- `pnpm check` and the Playwright suite pass.
