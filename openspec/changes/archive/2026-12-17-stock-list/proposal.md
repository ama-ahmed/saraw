# Proposal

## Why

Live prices reach the browser (feature 1), but nothing shows them yet. The stock list is the
app's first screen, and the place where the blocking quality targets are proven: 5,000 rows at
60 updates a second, at most 200 KB of first JavaScript, no serious accessibility violations
(decision 0009). It needs the server to say which stocks exist, so it also brings the first
REST endpoint the web app calls.

## What Changes

- **Server (`apps/server`)**
  - New `GET /api/stocks`: every stock in the universe with symbol, company name and sector.
    No prices: live prices only come over the socket.
  - REST endpoints the web app calls live under `/api`; `GET /health` stays at the root for
    infrastructure. This settles feature 1's open question about REST paths (the dev proxy
    already forwards `/api` unchanged).
  - The response carries an `ETag` and `Cache-Control: no-cache`, and a request with a matching
    `If-None-Match` gets `304` with no body, so revalidating the list costs almost nothing.
  - `CORS_ORIGIN` starts working: when set, REST responses to that origin allow it. Done in a
    few lines, without a package.
  - REST errors use the documented shape (`code`, `message`): `404 not_found` for unknown paths
    under `/api`, `500 internal_error` for failures.
  - Additions only: protocol version 1, no socket message changes.
- **Web (`apps/web`)**: the Markets screen from `docs/design.md`.
  - Tailwind and shadcn/ui with the approved design tokens; system font; light theme.
  - The stock list cached with React Query and kept in localStorage for 24 h under the app
    version, as decision 0008 says, and revalidated once on every page load. Live prices
    never go into it.
  - A virtualized list (TanStack Virtual, page scrolling, fixed row heights): a table at 640 px
    and wider, cards below. Each price cell reads its quote with `useQuote`; a tick re-renders
    only the cells whose quote changed.
  - Subscriptions follow the visible rows plus one screen above and below. They change only
    when the visible rows leave that range, at most once per 150 ms (first and last change of a
    burst). Price cells read quotes without subscribing, so scrolling cannot bypass the throttle.
  - A price flash with the Web Animations API, skipped for reduced motion, while not live,
    during fast scrolling and for a row's first value.
  - Search (symbol or company name) and sort (symbol or sector, both directions).
  - An "Updates per second" control (1, 10, 30, 60) that sends `config` on the connection.
  - A stats panel (frames/s, messages/s, rows updated/s), off by default.
  - Connection chip, banners for reconnecting, offline and an out-of-date page; loading,
    empty and error states; an error boundary around the list.
  - Small additions to the market layer: read a quote without subscribing, activity counters
    for the stats panel, the tick rate in effect, and why the connection is offline (browser
    offline or version refused), so the banner can say which.
- **Contract (`docs/api`)**: `rest.md` documents `GET /api/stocks`, the `/api` rule, ETag
  revalidation, CORS and the REST error shape, with examples; `README.md` marks `CORS_ORIGIN`
  as used and fixes the example-test wording (below).
- **Tests**: Playwright arrives, in `e2e/` at the repository root, on its own ports (it never
  uses or stops the dev servers on 5173 and 8080):
  - end-to-end specs against the real server and web app, including a live socket smoke test;
  - `@ui` screenshots at 1280 x 800 and 375 x 812 with axe in every main state;
  - `@perf` at 5,000 rows and 60 updates/s on a production build: p95 frame work under 8 ms,
    no long animation frame over 50 ms, plus a check that the load was really applied;
  - a first-JavaScript size check against 200 KB gzipped.
- **Feature 1 follow-ups folded in** (they touch the same code):
  - REST paths settled (above); Playwright and a live socket smoke spec (above).
  - Measure server CPU with one client at 60 ticks/s and 1,000 subscriptions, and the cost of
    `decode` on a 1,000-quote message; numbers go into decisions 0012 and 0007.
  - `QuoteStore.apply` takes its `source` as a required argument.
  - `docs/api/README.md`: the web app checks every REST response example for the endpoints it
    calls (it does not call `GET /health`).
  - Tests: dispose the `MarketSocket`s in `clientExamples.test.ts`; keep the restart test in
    `marketSocket.test.ts` inside the connect timeout; make the example shape checks tell
    integers from floats; replace the fixed 1 s window in the real-socket rate test; add an
    app-level "prices move without clients" test.
  - Not included: the workflow follow-ups, already done on `main`.

## Capabilities

### New Capabilities

- `stock-catalog`: the server's list of the stocks it offers over REST (symbol, name, sector):
  shape, agreement with the price socket's universe, revalidation, cross-origin access and REST
  errors.
- `stock-list`: the Markets screen in the web app: loading and caching the catalog, live prices
  per visible row, subscriptions that follow scrolling, the price flash, search, sort, the
  updates-per-second control, the stats panel, connection and error states, layout at desktop
  and phone sizes, accessibility, and the performance and size targets.

### Modified Capabilities

- `live-quotes`: four additions, no change to existing requirements: reading a quote without
  subscribing, activity counters, the tick rate in effect, and why the connection is offline.

## Impact

- **Code**: `apps/server/src/app.ts` and a new REST module, `apps/server/src/protocol/` (REST
  types), `apps/server/src/index.ts` (`CORS_ORIGIN`); `apps/web/src/` (new screen, components,
  styles, query setup), `apps/web/src/market/` (the three additions, required `source`),
  `apps/web/vite.config.ts` (proxy target from an env variable, a preview proxy, the app
  version); new `e2e/`.
- **Contract**: `docs/api/rest.md`, `docs/api/README.md`, new `docs/api/examples/rest/*.json`.
- **Packages** (listed in design.md, installed only after approval): TanStack Virtual, TanStack
  Query with its persister, Tailwind, the shadcn/ui runtime pieces (web); Playwright and axe
  (repository root, dev only). None on the server.
- **Decisions**: a new note for REST paths and list caching (amends 0008's "fresh for 1 h"),
  a new note for the list's subscription window; numbers recorded in 0007, 0009 and 0012.
- **Not touched**: socket messages, the price simulator's behavior, the stock detail page and
  the watchlist (features 3 and 4). Rows do not link anywhere yet.

## Decisions to confirm

1. REST under `/api` (`GET /api/stocks`); `GET /health` stays at the root.
2. Revalidate the cached list once per page load (cheap with the ETag), instead of trusting it
   for 1 h. Without this, a browser that saw 151 stocks keeps showing 151 for up to an hour
   after the server restarts with `STOCK_COUNT=5000`.
3. `CORS_ORIGIN` handled by hand (exact origin match, GET only) rather than with `@fastify/cors`.
4. The list owns subscriptions; price cells only read. This is what makes the 150 ms throttle
   real.
5. The perf run: 10 s on a production build, 5 s still then 5 s scrolling, at 60 updates/s with
   5,000 rows.
