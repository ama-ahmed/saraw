# Mini Trading App

A small trading app built for the Sarwa take-home. It shows a live stock list over a socket, a
stock page with a price history chart, and a watchlist. Prices are simulated by the server, but
everything else behaves like a real deployment: two apps that share no code, a written
contract between them, and a client that copes with reconnects, slow networks and a list of up to 20,000 stocks
updating 60 times a second.

![Markets on a desktop: live stats, market breadth, top movers, most active, sectors today, and the live stock table with day range, 1D sparkline, volume, market cap and stars](docs/screens/markets-desktop.png)

| Stock page | Watchlist on a phone |
|---|---|
| ![The stock page of Apple Inc.: range cards over a 1D chart with its high and low marked, the price panel and live ticks on the right](docs/screens/stock-desktop.png) | ![The Watchlist view on a 375 px phone, as cards](docs/screens/watchlist-phone.png) |

**What you can do**

- **Markets** (`/`): a market dashboard over 151 real tickers (see
  [Markets dashboard](#markets-dashboard)). A summary on top: market breadth as a gauge, the top
  gainer and loser, the most active stocks, and a bar per sector with its average change. Below
  it a table with live price, change, change %, the day's range, a line of the day, volume and
  market cap. Only the table scrolls, so the summary and the filters stay in view. Search by
  symbol or name, filter by sector, and sort by any column (a sort by a live value re-orders the
  rows once a second, see [Price sorting](#price-sorting)). A "Stream settings" panel runs the
  stream like a trading desk's stress test (see [Live controls](#live-controls)):
  - switch the list to 1,000, 5,000 or 20,000 stocks without restarting anything;
  - pause and resume prices;
  - send 5, 20 or 50 % of the rows on screen per update;
  - pick 1, 10, 30 or 60 updates a second.

  A readout always shows frames per second, the slowest frames, cells and messages per second.
- **A stock page** (`/stocks/AAPL`): a trading desk. Four range cards (past day, week, month,
  year) with each one's return and low to high; a history chart in the color of the return,
  with its high and low marked and, on 1D, the previous close; a price panel with the day
  range, volume, previous close and market cap; and the last nine live ticks. Everything
  follows the live price. The page makes two requests: the stock with its four ranges
  (`GET /api/stocks/{symbol}`) and the selected range's history; another history loads only
  when you pick its card. The chart's code loads only when you open a stock.
- **A watchlist**: star a stock in the list or on its page. It is kept in this browser, and the
  "Watchlist" view of Markets (`/?view=watchlist`) shows only those stocks.
- **The connection is always visible**: Connecting, Live, Reconnecting or Offline. The last
  prices stay on screen while the socket reconnects.

## Contents

- [Quick start](#quick-start)
- [Scripts](#scripts)
- [Configuration](#configuration)
- [Deploying the two apps separately](#deploying-the-two-apps-separately)
- [Tests](#tests)
- [Architecture](#architecture)
- [Live controls](#live-controls)
- [Price sorting](#price-sorting)
- [Markets dashboard](#markets-dashboard)
- [Key decisions](#key-decisions)
- [Quality numbers](#quality-numbers)
- [How it was built: the AI setup](#how-it-was-built-the-ai-setup)
- [Trade-offs at scale](#trade-offs-at-scale)
- [Known limitations and next steps](#known-limitations-and-next-steps)

## Quick start

You need **Node 22.20 or later** and **pnpm 10** (the repo pins `pnpm@10.20.0` in
`package.json`). The simplest way to get that pnpm is Corepack, which ships with Node:

```bash
corepack enable
```

That puts a `pnpm` shim next to your Node install. If you already have pnpm 10, skip it.

```bash
pnpm install
pnpm dev
```

`pnpm dev` starts the server on <http://127.0.0.1:8080> and the web app on
<http://localhost:5173>. Open the web app; the Vite dev server forwards `/api` and `/ws` to
the server.

To run the tests in a browser, install Chromium **into the project** once (it goes into
`node_modules`, not your home folder):

```bash
pnpm e2e:install
```

Then:

```bash
pnpm check      # lint, app boundaries, typecheck, unit and contract tests
pnpm e2e        # end-to-end and @ui (screenshots + axe) specs
```

The Playwright runs start their own copies of both apps on their own ports (8180, 8181, 5180,
5181; the smoke test 8280, 5280, 5281), so they never touch a `pnpm dev` you have running.

## Scripts

From the repository root:

| Script | What it does |
|---|---|
| `pnpm dev` | Server (8080, `tsx watch`) and web app (5173, Vite) together |
| `pnpm build` | Builds both apps: `apps/server/dist` and `apps/web/dist` |
| `pnpm check` | `lint`, `boundaries`, `typecheck` and `test`, in that order. "Done" in this repo means this passes |
| `pnpm lint` | Biome: lint and format check |
| `pnpm format` | Biome: format and apply safe fixes |
| `pnpm boundaries` | Fails if one app imports from the other (`scripts/check-app-boundaries.mjs`) |
| `pnpm typecheck` | TypeScript 7 for both apps and for `e2e/` |
| `pnpm test` | Vitest: unit, component and contract (example) tests of both apps |
| `pnpm e2e:install` | Installs Playwright's Chromium into `node_modules` |
| `pnpm e2e` | Playwright: end-to-end specs and the `@ui` screenshot and axe specs |
| `pnpm e2e:perf` | Playwright on a production build: the stress runs at 20,000 and 5,000 stocks, switching size under load, the size budget, the chart loading on demand |
| `pnpm e2e:smoke` | The separate-deploy smoke test: built server and built web app on two origins |
| `pnpm openspec <args>` | The OpenSpec CLI, installed in the project (telemetry off) |
| `pnpm skills <args>` | The skills CLI, pinned, for installing agent skills into the project |

Per app (`pnpm --filter @app/server <script>`, `pnpm --filter @app/web <script>`):

| App | Script | What it does |
|---|---|---|
| server | `dev` | `tsx watch src/index.ts` |
| server | `build` | `tsc -p tsconfig.build.json`: plain JavaScript in `dist/` |
| server | `start` | `node dist/index.js` (run `build` first) |
| server | `typecheck` | `tsc --noEmit` |
| web | `dev` | Vite dev server on 5173 |
| web | `build` | Production build in `dist/` |
| web | `preview` | Serves `dist/` with the same `/api` and `/ws` proxy as `dev` |
| web | `typecheck` | App and test `tsconfig`s |

## Configuration

| App | Variable | Meaning | Default |
|---|---|---|---|
| server | `PORT` | Port for REST and the socket. Whole number 0 to 65535; 0 picks a free port | `8080` |
| server | `HOST` | Address to listen on. Use `0.0.0.0` in a container | `127.0.0.1` |
| server | `STOCK_COUNT` | Size of the default list, 1 to 20,000: what `GET /api/stocks` answers without `count`. The server always simulates 20,000 stocks (151 real, then generated ones, the same on every start); the web app asks for the size it shows with `count` | 151 real stocks |
| server | `CORS_ORIGIN` | The web app's origin when it is served from another origin, for example `https://app.example.com` | unset: no CORS headers |
| web (build time) | `VITE_API_URL` | The server's address, for REST and the socket, for example `https://api.example.com` | empty: the page's own origin |
| web (dev, preview) | `API_PROXY_TARGET` | Where `vite dev` and `vite preview` forward `/api` and `/ws` | `http://127.0.0.1:8080` |

The server checks all four of its variables before it starts. If any is wrong it prints one
message listing every problem and exits with code 1. The web build stops if `VITE_API_URL` is
not an `http` or `https` address. The full rules are in
[docs/api/README.md](docs/api/README.md#running-each-app-on-its-own).

## Deploying the two apps separately

The server and the web app are separate products: different hosts, different release
times. They share no code; what they agree on is written down in [docs/api](docs/api/README.md)
(decision [0011](docs/decisions/0011-written-contract-no-shared-code.md)).

**The server** runs on any Node 22.20+ host:

```bash
pnpm install --frozen-lockfile
pnpm --filter @app/server build
PORT=8080 HOST=0.0.0.0 CORS_ORIGIN=https://app.example.com pnpm --filter @app/server start
```

At runtime it needs only `fastify`, `@fastify/websocket` and `zod`; no TypeScript tooling.
`GET /health` answers `{"status":"ok"}` for a load balancer. On `SIGTERM` (or `SIGINT`) it
stops taking connections, closes every price socket with close code 1001, drops any socket that
has not answered 2 seconds later, and exits with code 0; open pages reconnect to the next
server run on their own. A bad setting stops it before it listens, with one message that lists
every problem.

**The web app** is static files:

```bash
VITE_API_URL=https://api.example.com pnpm --filter @app/web build
```

Upload `apps/web/dist/` to any static host, and have the host answer unknown paths with
`index.html` (so a deep link like `/stocks/AAPL` works). Set the server's `CORS_ORIGIN` to the
web app's origin: browsers check REST responses for CORS (WebSockets are not checked).

**Order of releases.** Within protocol version 1 changes only add, and the server supports
the current and the previous version, so release the server first, then the web app
([docs/api/README.md](docs/api/README.md#changing-the-contract)).

`pnpm e2e:smoke` checks exactly this setup on one machine: the built server under `node` on
8280, and the built web app served as plain files on 5280, with `CORS_ORIGIN` set. It checks
that the list loads across origins, prices arrive, a deep link draws its chart, another origin
is refused, and a page reconnects after the server restarts.

## Tests

| Layer | Tool | Where | Run |
|---|---|---|---|
| Unit and component | Vitest (happy-dom for the web app) | next to the code, `*.test.ts(x)` | `pnpm test` |
| Contract (examples) | Vitest + the JSON examples in `docs/api/examples` | each app tests its own side, in both directions | `pnpm test` |
| End-to-end | Playwright, real server and web app | `e2e/*.spec.ts` | `pnpm e2e` |
| Screenshots and accessibility | Playwright `@ui` + axe, 1280 x 800 and 375 x 812 | `e2e/ui/*.spec.ts`, screenshots in `test-results/screens/` | `pnpm e2e` |
| Performance and size | Playwright `@perf` on a production build | `e2e/perf/*.spec.ts` | `pnpm e2e:perf` |
| Separate deployment | Playwright on the built apps, two origins | `e2e/smoke/*.spec.ts` | `pnpm e2e:smoke` |

On the final build (2026-12-18, after feature 6): `pnpm check` runs 778 unit, component and
contract tests in 56 files; `pnpm e2e` runs 233 Playwright tests (one is skipped on macOS: a
Ctrl-click there is a right click, and the Meta-click test covers it); `pnpm e2e:perf` runs 6
and `pnpm e2e:smoke` 6. One of the 778 builds the server and measures its CPU for 10 s.

Because the apps share no code, the compiler cannot catch a contract mismatch. Each app's tests
read the examples in `docs/api/examples`: what it receives must parse with its own schemas,
and what it really sends must have the same fields and types as the example. The end-to-end
specs then run the real apps together.

## Architecture

```mermaid
flowchart LR
  subgraph server["apps/server (Node, Fastify)"]
    sim["Price simulator<br/>one step per tick"]
    sock["Price socket /ws?v=1<br/>per connection: subscriptions, tick rate,<br/>pause, rows per tick, breadth,<br/>rank, summary, batched quotes, heartbeat"]
    rest["REST /api<br/>stocks?count= (ETag, gzip) · history"]
    sim --> sock
    sim --> rest
  end

  subgraph web["apps/web (React 19, Vite)"]
    ms["MarketSocket<br/>one per app, outside React<br/>decode with zod, reconnect, ref-counted subscribe"]
    qs["Quote store<br/>Map by symbol, flushed once per frame"]
    uq["useQuote(symbol)<br/>useSyncExternalStore"]
    rows["Virtualized rows<br/>memoized by symbol;<br/>each price cell reads its own quote"]
    win["Subscription window<br/>rows on screen ± one screen"]
    rq["React Query<br/>stock list per size (151 in localStorage, 24 h)<br/>history (memory only)"]
    chart["Price chart<br/>Lightweight Charts, loaded on demand"]
    ms --> qs --> uq --> rows
    win -- "subscribe / unsubscribe" --> ms
    uq --> chart
    rq --> rows
    rq --> chart
  end

  sock <-- "WebSocket: hello, config, snapshot, quotes, breadth, rank, summary" --> ms
  rest -- "HTTP JSON" --> rq
```

- **Prices never go through React state.** The socket writes quotes into a store outside React.
  The store notifies once per animation frame, and only the cells subscribed to a symbol that
  changed render again: a tick never renders the list
  ([0002](docs/decisions/0002-subscribe-to-prices-by-symbol.md),
  [0014](docs/decisions/0014-list-owns-price-subscriptions.md)).
- **Only what is on screen is subscribed.** The virtualized list subscribes the visible rows
  plus one screen above and below, throttled to 150 ms. The server sends a `snapshot` for new
  symbols and then batched `quotes` with only the latest value per symbol, at the tick rate the
  client asked for ([0012](docs/decisions/0012-price-socket-details.md)).
- **React Query holds request-and-response data only**: the stock list, one entry per size
  (the default 151 cached in `localStorage` for a day, every size revalidated with an `ETag` on
  every load) and the chart history
  (memory only). Live prices are never cached
  ([0008](docs/decisions/0008-cache-policy.md), [0013](docs/decisions/0013-rest-paths-and-list-caching.md),
  [0017](docs/decisions/0017-price-history-endpoint.md)).
- **Validated at the boundary**: every socket message and REST response goes through the web
  app's own zod schemas; the server validates what clients send
  ([0007](docs/decisions/0007-parse-on-main-thread-validate-at-boundary.md)).
- **The watchlist** is a small store over `localStorage`, read per symbol, so a star renders one
  star and the count ([0018](docs/decisions/0018-watchlist-store.md)).

```
apps/server     Fastify: price simulator, REST, price socket
apps/web        Vite + React 19 + TypeScript + Tailwind + shadcn/ui (Base UI)
docs/api        the contract: documents + one JSON example per message
docs/decisions  one note per decision
e2e/            Playwright: e2e, @ui, @perf, smoke
openspec/       specs (what the system does) and archived changes (how each feature was planned)
.claude/        agents, workflows, skills, hooks: the AI setup
```

## Live controls

Feature 6 added a stress mode modelled on tablecn's rapid data-grid demo, with the same kind of
controls. Since feature 8 Stocks, Rows per tick and Updates per second sit in the "Stream
settings" panel that slides in from the right; its button shows the current setup
(`151 stocks · 10/s · 20%`), and Pause and the readout stay in the header
([0020](docs/decisions/0020-live-controls-universe-and-visible-rows.md),
spec [`market-controls`](openspec/specs/market-controls/spec.md)):

| Control | What it does |
|---|---|
| **Stocks** 151 / 1,000 / 5,000 / 20,000 | Loads that list with `GET /api/stocks?count=N` (gzipped: 127 KB at 20,000 instead of 1.55 MB). Kept in the address (`/?stocks=20000`) and in links to stock pages, so Back and shared links keep the size. Search, sort and scroll stay |
| **Pause / Resume** | Sends `paused` in the socket's `config`: the server stops quotes and breadth for this connection; rows scrolled into view still get their price. Leaving Markets resumes |
| **Rows per tick** 5 / 20 / 50 % | Each batch considers a random ⌈P % × subscribed⌉ of the rows this tab subscribed to |
| **Updates per second** 1 / 10 / 30 / 60 | The connection's tick rate, as before |
| **Stats readout** | fps, p95 frame time, cells/s (rows updated × 3 cells) and messages/s, over the last second. It renders on its own, never the list |
| **Breadth gauge** (summary) | Advancing and declining counts for the whole chosen list, sent by the server once a second |

**Only the visible rows stream, unlike tablecn.** tablecn's demo updates every row it holds in
memory. Here the list subscribes the rows on screen plus one screen above and below, and the
server sends only those. Streaming all 20,000 rows at 60 updates a second and 50 % would be
about 600,000 quotes a second, roughly 40 MB/s of JSON parsed on the main thread to repaint the
30 rows a person can see. 20,000 stocks still stress what matters in a browser: the list data
(sorting and searching 20,000 rows), the virtualizer, subscription churn while scrolling, and
the server's list and breadth work. We kept this design rather than add a "stream all rows"
switch.

**At 20,000 stocks** (2026-12-18, production build, headless Chromium, 60 updates a second,
50 % rows per tick, scrolling the table for 10 s, with every dashboard column): frame work p50
3.7 ms, **p95 5.1 ms**, max 7.1 ms, no long animation frame, 62 messages a second. Switching from 151 to 20,000 under load: no long
frame. The server simulates every one of the 20,000 stocks 60 times a second for 11 to 12 % of
one core with no client (limit 15 %).

## Price sorting

Price, Change and Change % sort high to low on the first press, low to high on the second; on a
phone they are in the sort select. The browser only holds live prices for the rows on screen,
so it cannot rank 20,000 stocks by itself. The server ranks them: while a price sort is on, the
app sends `rankBy` and `rankCount` in its `config`, and the server answers with a `rank`
message once a second, the symbols of the list in ascending order
([0021](docs/decisions/0021-price-sort-ranked-by-the-server.md)). The app reverses it for high
to low and applies search and the watchlist view on top. Prices keep updating live between two
orders, so two neighbouring rows can be out of order for up to a second; while paused or
offline the order stays as it is.

| Stocks | `rank` message | Server sort |
|---|---|---|
| 151 | 1.0 KB | 0.03 ms |
| 5,000 | 38.9 KB | 0.95 ms |
| 20,000 | 156 KB | 4.2 ms |

With a price sort on at 5,000 stocks, 60 updates a second and 50 % rows per tick, frame work
p95 is 3.5 to 4.1 ms with no long animation frame (headless Chromium).

## Markets dashboard

Feature 8 turned Markets into a dashboard, chosen by the user from five designs on a design
canvas ([0022](docs/decisions/0022-table-scrolls-on-desktop-and-dashboard-data.md), change
`markets-dashboard`).

- **Only the table scrolls on desktop.** The screen is one window high; the table takes the
  height left (at least 220 px) and scrolls in its own box with its header pinned, so zooming
  out or a taller window shows more rows. On a phone the page scrolls with cards, as before.
- **Summary**: breadth as a gauge, the top gainer and loser, and the 3 most active stocks by
  volume. **Sectors today**: one row per sector, A to Z (the order never changes with the
  figures), with a bar for its average change and its up and down counts; pressing a row
  filters the table. "Hide summary" folds both away and is
  remembered.
- **Sector filter**: a dropdown, a chip that clears it, and each row's sector chip.
- **Columns**: Day range (session low to high, a marker at the price, a tick at the previous
  close), 1D (a small line of the day), Volume and Market cap, all sortable.

The browser only holds prices for the rows on screen, so everything that needs the whole list
comes from the server, as breadth and price ranks already did: a `summary` message once a second
(sectors, movers, most active), `rankBy: "volume"`, and per quote the session `low`, `high` and
`volume`. Market cap and average volume come with the stock list; the 1D line comes with a row's
first quote (`spark`, 32 points of the same history as the stock page's chart). Market caps and
volumes are simulated. Cost at 20,000 stocks: one summary takes 0.6 ms, a quote grows from 86 to
126 bytes.

## Key decisions

Each real choice has a note with the options and what was given up
([index](docs/decisions/README.md)).

| # | Decision |
|---|---|
| [0001](docs/decisions/0001-vite-react-spa-over-nextjs.md) | Vite + React SPA, not Next.js |
| [0002](docs/decisions/0002-subscribe-to-prices-by-symbol.md) | Subscribe to prices by symbol, per connection, in memory |
| [0003](docs/decisions/0003-evaluate-optimize-loop.md) | Stop the review-and-fix loop on progress, not a fixed count |
| [0004](docs/decisions/0004-lean-list-over-tablecn-data-grid.md) | A lean stock list instead of tablecn's data grid |
| [0005](docs/decisions/0005-orchestration.md) | Subagents for approval steps, a workflow for build + evaluate; models per role |
| [0006](docs/decisions/0006-spec-driven-with-openspec.md) | OpenSpec, installed in the project only |
| [0007](docs/decisions/0007-parse-on-main-thread-validate-at-boundary.md) | Parse on the main thread, validate at the boundary |
| [0008](docs/decisions/0008-cache-policy.md) | Cache by kind of data; never cache live prices |
| [0009](docs/decisions/0009-quality-targets.md) | Quality targets: 110+ FPS, frame budget, bundle, axe |
| [0010](docs/decisions/0010-tooling.md) | pnpm workspaces, TypeScript 7, Biome, Vitest |
| [0011](docs/decisions/0011-written-contract-no-shared-code.md) | The apps share a written contract, not code |
| [0012](docs/decisions/0012-price-socket-details.md) | Price socket: hello first, reject versions after the handshake, send only the latest value |
| [0013](docs/decisions/0013-rest-paths-and-list-caching.md) | REST under `/api`, the stock list revalidated on every load, CORS by hand |
| [0014](docs/decisions/0014-list-owns-price-subscriptions.md) | The list owns its price subscriptions; price cells only read |
| [0015](docs/decisions/0015-router-wouter.md) | Route with wouter, plus a small layer for scroll, list state and focus |
| [0016](docs/decisions/0016-chart-lightweight-charts.md) | Lightweight Charts, loaded on demand |
| [0017](docs/decisions/0017-price-history-endpoint.md) | Price history: one point per interval, anchored at the live price, kept in memory |
| [0018](docs/decisions/0018-watchlist-store.md) | The watchlist: a small store over localStorage, shown as a view of Markets |
| [0019](docs/decisions/0019-server-build-shutdown-and-smoke-test.md) | Build the server with tsc, shut down with 1001, smoke-test two origins |
| [0020](docs/decisions/0020-live-controls-universe-and-visible-rows.md) | Live controls: one 20,000-stock universe, gzip by hand, sampled batches, visible rows only |
| [0021](docs/decisions/0021-price-sort-ranked-by-the-server.md) | Price sorting: the server ranks the stocks and sends the order once a second |
| [0022](docs/decisions/0022-table-scrolls-on-desktop-and-dashboard-data.md) | Markets dashboard: the table scrolls in its own box on desktop; whole-list figures come from the server |
| [0023](docs/decisions/0023-keep-lightweight-charts.md) | Stock page: keep Lightweight Charts (56 KB gzipped, on demand), not the full TradingView library |
| [0024](docs/decisions/0024-one-stock-endpoint.md) | Stock page: one `GET /api/stocks/{symbol}` with the four ranges' figures, instead of the stock list and four histories |
| [0025](docs/decisions/0025-hidden-tab-pause-and-quote-eviction.md) | A hidden tab pauses its stream; the quote store forgets quotes nobody reads or subscribes to for 30 s |

## Quality numbers

Targets from [0009](docs/decisions/0009-quality-targets.md), all blocking in the review loop.
Measured on 2026-12-18 on the final build.

| | Measured | Target |
|---|---|---|
| FPS by hand, 5,000 rows at 60 updates/s, 120 Hz Mac | **pending: to be measured by hand** | 110+ |
| Frame work, 20,000 stocks at 60 updates/s and 50 % rows per tick, headless Chromium (10 s run) | p50 3.7 ms, **p95 5.1 ms**, max 7.1 ms; 0 long animation frames | p95 under 8 ms, no long frame over 50 ms |
| Same at 5,000 stocks | p50 3.7 ms, p95 5.0 ms, max 6.7 ms; 0 long animation frames | same |
| Messages received in those runs | 62 per second | at least 50 per second |
| Switching from 151 to 20,000 stocks under load | 0 long animation frames | no frame over 200 ms |
| First JavaScript download | **193.8 KB** gzipped (after the stock-summary change) | at most 200 KB gzipped |
| Chart chunk, loaded on demand | 59.7 KB gzipped | not in the first download |
| Server CPU, 1,000 subscriptions at 60 ticks/s | 8.6 % of one core (Session 2) | under 50 % |
| Server CPU simulating 20,000 stocks, no client, built server | 1.13 to 1.15 s per 10 s (11 to 12 % of one core) | under 1.5 s per 10 s |
| Stock list at 20,000, gzipped | 127 KB (1.55 MB plain) | at most 300 KB |
| Decoding 1,000 quotes | median 0.47 ms (Session 2) | under 2 ms |
| axe | no serious or critical violation on any screen at 1280 x 800 and 375 x 812 | none |

Headless Chromium does not run at 120 Hz, so the frame-work numbers are a proxy; the real
target is checked by hand with the stats readout and the browser's FPS meter.

## How it was built: the AI setup

AI use was encouraged, so the setup that built this app is committed and is part of the
deliverable. The full story, with every run, gate and mistake, is in
[docs/ai-workflow.md](docs/ai-workflow.md).

**The flow per feature.** Each feature is one [OpenSpec](openspec/) change, with gates where
the user approves:

```
1. Proposal, design, spec scenarios, tasks (OpenSpec) ......... user approves
2. Contract in docs/api, list of new packages ................ user approves
3. build-feature workflow: backend-agent ∥ frontend-agent, then test-engineer, then commit
4. evaluate-optimize loop: scripted checks + read-only reviewers → fixes, up to 4 rounds
5. Run report ............................................... user approves
6. Archive the change, log the run, merge
```

**Agents** (`.claude/agents/`), each with its own model, tools and preloaded skills. Builders
may edit only their own folder; reviewers edit nothing.

| Agent | Model | Does |
|---|---|---|
| Orchestrator (main session) | Opus | Proposals, gates, hand checks, runs the workflows |
| contract-agent | Opus, high effort | Writes `docs/api` and the specs; checks both apps against them in review |
| backend-agent, frontend-agent | Sonnet | Build their app against the approved change and contract |
| test-engineer | Sonnet | Writes Vitest and Playwright tests from the spec scenarios |
| code-reviewer | Opus in round 1, Sonnet after | Correctness, contract use, React performance, the project rules |
| test-reviewer | Sonnet | Maps every scenario to the tests that check it, runs them |
| ui-reviewer | Sonnet | Screenshots at two sizes, axe, the design rules |
| checks-runner, commits, ticks | Haiku | Mechanical steps |

**Workflows** (`.claude/workflows/`) are committed scripts, so the process is reviewable and
the same for every feature. `build-feature` runs the builders in parallel, then the Tests
tasks, then commits. `evaluate-optimize` is the review-and-fix loop: scripted checks plus the
reviewers whose files changed; each blocking finding goes to the agent that owns the file;
it stops when a round is clean, when the same findings come back (stuck), or after 4 rounds
([0003](docs/decisions/0003-evaluate-optimize-loop.md),
[0005](docs/decisions/0005-orchestration.md)). Git steps run
`.claude/scripts/workflow-git.mjs`, which refuses `main` and writes the commit attribution
itself.

**Skills** (`.claude/skills/`, `.agents/skills/`): four written for this project
(`market-data-contract`, `live-data-ui`, `e2e-testing`, `decision-record`), six vetted and
pinned external ones (one patched to stop downloading an unpinned CLI), and OpenSpec's seven.
How they were found and vetted: [docs/ai-setup/skills.md](docs/ai-setup/skills.md).

**Hooks and permissions** (`.claude/settings.json`): global installs are blocked, every edited
file is formatted by Biome, and a builder cannot finish while typecheck fails. `git push` is
denied. [docs/ai-setup/permissions.md](docs/ai-setup/permissions.md).

**What went wrong, and how it was fixed.** The review loop caught a lot (missing tests, a blank page when storage is blocked,
client errors answered with 500, focus lost after a removal), but the most useful lessons came
from what it missed and from the process itself breaking. Each fix is committed:

| What happened | Fix |
|---|---|
| The first shared `packages/contracts` tied the two apps together | Replaced by a written contract with JSON examples, one set of types per app, example tests in both directions and a boundary check (0011) |
| Prices moved 3 to 5 % in 20 s, and the spec allowed it | Found in the orchestrator's hand check, not by a reviewer; the step was made about 10 times smaller |
| The list subscribed rows 0 to 27 instead of 0 to 19 | Unit tests with mocked layout passed; an exact e2e check of the socket frames found two causes |
| A Haiku commit agent kept replacing the co-author line with its own, even after a prompt fix | Commits run a committed script that writes the message and checks the commit it made |
| A failing test stopped the build before it committed or reviewed anything | Failing tests are returned apart from questions for the user, and become blocking findings in the loop |
| A test reviewer edited a spec file during review, and the edit was left uncommitted | A separate read-only `test-reviewer`; after every round `git status` turns any changed file into a finding |
| Fix agents returned absolute paths, so code and UI reviewers were silently skipped in round 2 | Every path is made repo-relative in one helper before routing, with dry-run cases for it |
| A spec scenario reworded mid-run made a test fail 2 runs in 7 | A rule in `CLAUDE.md`: check the new wording against the whole spec and run the affected tests 10 times |
| Back did not restore the list's scroll under React StrictMode | The list's unit tests had no virtualizer; test-engineer's e2e test traced the `scrollTo` calls |
| An approval to archive arrived relayed from another session after the user had said "not yet" | Auto mode refused it; approvals count only when the user gives them in the session that asks |
| Raising Fastify's parameter limit to let a long symbol reach its 404 only moved the edge: 1,001 characters still got a 400 | test-reviewer tried longer symbols in round 1; the limit's own error now answers the same 404 |
| A test meant to prove new sockets are refused during shutdown connected after the process had already exited, so it could not fail | An independent review of the fix commit; the test now holds the shutdown open and checks the 503 while the process is alive |
| A client whose network vanished would hold a deploy's shutdown open until the 5 s cap, ending in exit code 1 | code-reviewer read the socket library's close path; sockets that do not answer the 1001 are dropped after 2 s |
| The design put the server's cost at 20,000 stocks at 4.6 % of a core, but that measured only the simulator's step; the built server used 7 to 14.5 % | The spec's CPU scenario is tested on the built server with `ps`; the hot loop was optimized, and the user raised the limit to 15 % after a run at exactly 1.00 s |
| A spec scenario said the last row at 20,000 stocks is a generated one; it is ZTS, a real stock | The build stopped with the question instead of changing the test; the scenario now searches for `ZAAAA`, run 10 of 10 |
| A fix task asked for a toolbar layout that cannot fit (1,090 px of controls in a 1,056 px column) | The loop stopped as stuck after the new layout tests failed twice; the user accepted the wrap and the tests now check it |

The workflows' stop rules were dry-run with fake agents (57 cases) before they ran for real.

## Trade-offs at scale

This is a take-home, not a production system, and some choices favour simple code over scale.
These are the ones that would hurt first, measured where possible.

### The price socket, per user

For each connection the server keeps the symbols it watches (with the last version it sent),
the connection's settings and up to five timers. On every tick that connection's own timer walks
its symbols, builds its own list of changed quotes and runs `JSON.stringify` on it. So if 2,000
users watch AAPL, the same AAPL quote is serialized 2,000 times: the work grows as users ×
symbols × rate.

Load test on 2026-12-19: a local Mac, 30 symbols per user, with the test clients on the same
machine, so the figures are rough.

| Users | Updates per second | Server memory | Server CPU (one core) | Data sent |
|---|---|---|---|---|
| 0 (simulator only) | – | 90 MB | 14 % | – |
| 500 | 10 | 101 MB | 45 % | 18 MB/s |
| 2,000 | 10 | 103 MB | 64 % | 72 MB/s |
| 2,000 | 60 | 131 MB | 94 % (full); only 1,703 connected | 118 MB/s |
| 5,000 | 10 | 165 MB | 94 % (full); only 4,270 connected | 125 MB/s |

- **Memory is not the limit:** about 7 to 15 KB per user.
- **CPU is.** One core fills up at about 4,000 users at 10 updates a second.
- **Then the network.** Each message is about 3.6 KB of uncompressed JSON (30 full quotes), so
  each user receives about 36 KB a second at 10 updates a second.
- **Slow users can hold memory.** A slow user is skipped only once 1 MB is waiting in its send
  buffer, so 1,000 slow users could hold about 1 GB.

What already holds up: a user only ever gets the latest price of a stock (each stock has a
version), so nothing queues; slow users are skipped instead of buffered; the browser subscribes
only to the rows on screen ([0014](docs/decisions/0014-list-owns-price-subscriptions.md),
[0020](docs/decisions/0020-live-controls-universe-and-visible-rows.md)); and every message has
size limits ([0012](docs/decisions/0012-price-socket-details.md)). A hidden browser tab pauses
its own stream, so the server sends it nothing but heartbeats
([0025](docs/decisions/0025-hidden-tab-pause-and-quote-eviction.md)).

What would change, in order of payoff:

1. Serialize each quote once per version and build each user's message from the cached strings.
2. One shared timer per rate (1, 10, 30, 60) instead of one per user.
3. An index from stock to the users who watch it, so a tick touches only the stocks that changed.
4. Smaller messages: changed fields only, a compact or binary format, or compression.
5. Gateway processes that only hold sockets, fed by a shared price source (see "One server
   instance" below).

### In the browser

Already handled ([0025](docs/decisions/0025-hidden-tab-pause-and-quote-eviction.md)): a hidden
tab (another tab in front, the window minimized, the phone locked) pauses the stream and catches
up with one batch when it is shown again, without touching the Pause button; and the quote store
forgets a stock's quote once nothing has read it or subscribed to it for 30 seconds, so memory
follows what the page uses, not everything it ever scrolled past.

The stream settings (stock count, updates per second, rows per tick) are there so a reviewer
can load the app; they are not what an end user would run, so their extremes are not listed as
limits here.

- **Performance was measured on a fast Mac in headless Chromium only.** Nothing ran on WebKit
  (iPhone Safari) or with a slowed-down CPU, while most users of an investing app are on phones.
- **The first download has about 6 KB of room left** (193.8 of 200 KB). The next feature will
  need to split something out of the first chunk.

## Known limitations and next steps

- **FPS by hand is pending.** The target is 110+ FPS on a 120 Hz Mac with 5,000 rows at 60
  updates a second ([0009](docs/decisions/0009-quality-targets.md)); the headless proxy passes
  with a wide margin, but the hand measurement has not been recorded yet.
- **Prices are simulated**, and history is computed from a seed, so it is the same on every
  start and ends at the live price; there is no real market feed, market hours or splits.
  Market caps and average volumes are approximate figures, and volume starts at 0 when the
  server starts.
- **One server instance.** Subscriptions live in the memory of the process that holds the
  socket. Several instances would each run their own simulator; a real feed would need a shared
  source (a pub/sub fan-out) behind them.
- **No accounts.** The watchlist lives in one browser's `localStorage`; it does not follow you
  to another device.
- **Light theme only**, and English only: numbers are formatted as `en-US` and there is no
  right-to-left layout for Arabic.
- **The price socket does not check `Origin`.** The prices are public and the socket uses no
  cookies, so a page on another site gains nothing by connecting. A socket that carries
  account data would need an origin check and auth.
- **Small known visual nits**: the chart's last-price label can cover a price-scale label
  (both are drawn by the chart library); the change on the stock page shows two arrows; the
  chart's loading placeholder is flat; "Try again" after a chart drawing error briefly shows the
  placeholder.
- **Price-sorted rows move under the pointer** once a second, so a click can land on a row that
  just moved. Holding the order while the pointer is over the list would fix it.
- **The gauge waits after a size change.** After picking another stock count, the breadth
  gauge and the summary show `—` until the server's next figures for that size (up to about a
  second), and while paused until Resume.
- **The summary streams while hidden.** "Hide summary" only hides it; the server keeps sending
  it once a second (0.6 ms of work at 20,000 stocks).
- **A row's sector chip is not a Tab stop**, so each star stays right after its row's link;
  keyboard users filter with the Sector dropdown.
- **Any list size costs one build.** The server accepts any `count` from 1 to 20,000 and keeps
  the last 8 sizes in memory. A size not in that cache is built, hashed and gzipped on the event
  loop (about 10 ms at 20,000), so a client asking for many different sizes in a row would slow
  every socket. The web app only asks for 151, 1,000, 5,000 and 20,000; a public server would
  want a rate limit or a fixed set of sizes.
- **Only the stocks on screen stream**, by design (see [Live controls](#live-controls)); this
  does not reproduce tablecn's every-row workload.
- **No container image.** The server runs on any Node host and the web app on any static host
  (see [above](#deploying-the-two-apps-separately)); a Dockerfile would be the next step for a
  platform that wants one.

**Next**, in order: measure FPS by hand; a shared price source so the server can scale out;
a server-side watchlist once there are accounts; a dark theme; an origin check and auth on the
socket when it carries anything private.
