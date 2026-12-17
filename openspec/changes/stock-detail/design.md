# Design

## Context

- Server: `GET /api/stocks` and the REST error handling live in `apps/server/src/rest/routes.ts`
  (registered on the root instance by `buildApp`). The simulator (`market/simulator.ts`) keeps the
  current price per stock and takes an injectable clock (`SimulatorOptions.now`). Today the error
  handler calls every client error on an existing route "body could not be parsed" and every
  framework error "not a valid URL" (0013's open follow-up).
- Web: one screen (`App.tsx` renders `Markets`), no router. The market layer gives `useQuote`
  (retains by default), `useMarketHandle()` (socket and quote store, whose `subscribe(symbol,
  listener)` notifies once per frame), `usePriceFlash`, the formatters, `useStocks()` (the list,
  restored from `localStorage`, then fetched again). `TooltipProvider` sits inside `Markets`.
- First JavaScript: 176.1 KB gzipped of 200 KB. Playwright runs its own servers (8180, 8181,
  5180, 5181); the developer's 5173 and 8080 are never touched.
- Decisions in force: 0002 (subscribe by symbol), 0008 (cache policy, amended here), 0011
  (written contract), 0013 (REST under `/api`), 0014 (the list owns its subscriptions; other
  screens use `useQuote` with retain).

## Goals / Non-Goals

**Goals:**
- A tick on the stock page costs a price text update and at most 4 chart updates a second: no
  React render of the page or the chart, no React Query activity.
- The first download grows only by the router and the stock page shell (estimate: under 12 KB).
- Every scenario in `specs/` checkable by a unit test or a Playwright spec.

**Non-Goals:**
- The watchlist star (feature 4): the title row keeps an empty 40 x 40 px slot for it.
- Candles, volume, zoom and panning, comparing stocks, ranges beyond 1Y (adding one later is a
  new row in the range table, an addition within version 1).
- Saving history to disk (0008 amended, decision 4).
- Prefetching the chart's code from the list (hover or idle). Possible later; it would muddy the
  "not requested on Markets" check.
- Hosting rules for deep links in production (a static host must serve `index.html` for any
  path): README in feature 5.

## REST endpoints (protocol version 1, additions only)

No socket change. contract-agent writes the exact document; it wins if this table disagrees.

| Method and path | Response | Notes |
|---|---|---|
| `GET /api/stocks/{symbol}/history?range=1D\|1W\|1M\|1Y` (**new**) | `200 { "symbol", "range", "intervalMs", "points": [ { "ts", "price" } ] }` | `Cache-Control: public, max-age` per range (table below). CORS headers as every `/api` response |
| same, symbol not in the universe | `404 not_found` | Any form: `NOPE`, `aapl`, over 100 characters (Fastify's `maxParamLength` sends that one to the not-found handler, which also answers `not_found`) |
| same, `range` missing, empty, unknown or repeated | `400 bad_request` | Checked after the symbol |
| client errors on any route | as before, with messages that say the cause | The order: decode the path, endpoint, path names, query, body |

| Range | `intervalMs` | Points | Covers | Step limit | Band around the last price | `max-age` |
|---|---|---|---|---|---|---|
| `1D` | 300,000 (5 min) | 288 | 24 h | 0.5 % | 5 % | 60 |
| `1W` | 1,800,000 (30 min) | 336 | 7 days | 1 % | 10 % | 300 |
| `1M` | 7,200,000 (2 h) | 360 | 30 days | 2 % | 20 % | 900 |
| `1Y` | 86,400,000 (1 day) | 365 | 365 days | 4 % | 50 % | 3600 |

Each point is an interval: `ts` is its start (a multiple of `intervalMs`, so in UTC), `price` the
price at its end; the last point is the interval still running, at the current price. The
simulated market trades around the clock, like the live simulator.

## Decisions

### 1. History is a pure function of the interval, anchored at the live price
`history(symbol, range, currentPrice, now)` in a new `apps/server/src/market/history.ts`:
- `L(k)`: a seeded "log level" for absolute interval index `k = ts / intervalMs`, from a few
  octaves of 1D value noise (smoothly interpolated hashed values at several scales), seeded by
  a hash of symbol and range. No state: `L(k)` depends only on symbol, range and `k`.
- `price(k) = max(0.01, round2(currentPrice × exp(L(k) − L(kLast))))`, with `kLast` the
  interval holding `now`; the last point is exactly `currentPrice`.
- The amplitudes per range are chosen so that `|L(k) − L(k−1)|` stays under the step limit and
  `|L(k) − L(kLast)|` inside the band, by construction, for any seed: the bounds hold for every stock
  without clamping.

Why: the spec asks for the same answer at the same moment and the same shape as the window
slides, which a seeded random walk cannot give without replaying from a fixed origin, and a
walk can drift out of any band. A pure function of `k` gives both, costs about 0.1 ms for 365
points, and needs no cache. The whole curve scales with the live price, so between two requests
a few minutes apart the past moves by the live price's change (well under 1 %), with the same
shape. Alternatives: a seeded random walk generated backward from the live price (simple, but
unbounded and its past changes as the window slides); one fine-grained base path shared by all
ranges (ranges would agree with each other, but 1Y at 5-minute resolution is 105,000 steps per
request). The ranges do not agree with each other (the 1W chart's last day is not the 1D
chart); acceptable for simulated data, written in decision 0017.

The route reads the current price from `simulator.quote(index)` and the time from the same
clock as the simulator (`AppOptions.simulator.now`, default `Date.now`), so tests can freeze
both.

### 2. Errors: validate in the handler, map framework errors by code
The history handler checks the symbol (404) and then the range (400) itself, without a Fastify
schema, so the order and the messages are ours. The error handler maps Fastify errors by their
`code`: content-type parser errors (`FST_ERR_CTP_*`: invalid or empty JSON, too large, unknown
media type) on an existing route become `bad_request` "Cannot read the request body: ...";
other client errors on an existing route `bad_request` "Cannot read the request"; the
not-found and 500 cases are unchanged. `frameworkErrors` keeps "not a valid URL" for
`FST_ERR_BAD_URL` only. Decision 0013 records the rule (path → 404, query → 400, in that order).
Alternative: Fastify's JSON schema validation for `range` (less code, but its messages and its
400-before-404 order are Fastify's, not the contract's).

### 3. Router: wouter, with a small layer of our own
`wouter` (decision 0015): `<Switch>` with `/`, `/stocks/:symbol` and a catch-all; `<Link>` for
row links (real `<a href>`, modifier keys and middle clicks left to the browser); `useSearch`
and `navigate(..., { replace: true })` for `?range=`. Our layer in `apps/web/src/routing/`:
- **History entry keys.** A custom location hook for `<Router hook>` gives every entry a key in
  `history.state` (the first one through `replaceState`). `history.scrollRestoration` is
  `manual`.
- **Leaving an entry** (before `pushState`, and in a `popstate` listener added before wouter's)
  saves `{ scrollY, view }` for the entry being left in an in-memory map. `view` is whatever the
  screen registered (Markets: search and sort). Coming back to a key restores them: Markets
  reads its `view` as initial state and scrolls once its rows are rendered. A new visit (a new
  key) gets defaults. Nothing is written to storage.
- **Focus and title.** Each screen's `<h1>` has `tabIndex={-1}` and is focused on mount when the
  screen was reached by an in-app navigation (not on the first load). Titles are React 19
  `<title>` elements rendered by each screen.
- **Upper-case symbols.** The stock route replaces `/stocks/aapl` with `/stocks/AAPL`, keeping
  the query.
- **Back link.** The stock page's "Markets" link is `<a href="/">`; when the previous entry is
  the list this page was opened from, a plain click calls `history.back()` (so the list comes
  back in place and history does not grow); otherwise it navigates to `/`.
Alternatives: React Router (73 KB gzipped for the whole package) and TanStack Router (36 KB)
leave too little of the 24 KB headroom; a hand-rolled router saves 2 to 3 KB but would own link
clicks and history edge cases that wouter already tests.

### 4. Data on the stock page
- **Facts** from `useStocks()`. The stock is *known* when it is in the list. It is *unknown*
  only when the list was fetched from the server during this page load (its `dataUpdatedAt` is
  after the app started) and does not hold it, or when the history answers 404. A restored
  list without the symbol means "wait". A symbol that does not match the documented format is
  unknown at once, with no request.
- **History** with React Query: key `['history', symbol, range]`, `staleTime` equal to the
  range's `max-age`, default `gcTime`, network mode `online` (a query waits while the browser is
  offline and runs when it is back: the offline state), one retry except for a 404, not
  persisted (the persister already writes only `['stocks']`). Fetched in parallel with the list.
  The web app's own zod schema in `src/market/protocol/` (tolerant: an invalid point is dropped
  and counted, a body without a `points` array is an error; points sorted and de-duplicated by
  `ts`). A 404 throws a distinct "not found" error.
- **Live price**: a leaf component calls `useQuote(symbol)` (retains) only when the stock is
  known; price, change and change percent as the list's cells format them; `usePriceFlash` on
  the price. The quote store is never written by the page.
- `TooltipProvider` moves from `Markets` to `App`, so both screens share it.

### 5. The chart: Lightweight Charts, lazy, fed imperatively
Decision 0016. `src/detail/chart/PriceChart.tsx` is the only module that imports
`lightweight-charts`; the page loads it with `lazy()`, starting the import as soon as the stock
page mounts (in parallel with the history). `Suspense` shows the chart placeholder; an error
boundary around it shows "Couldn't load the chart" with "Try again", which resets the boundary
and imports again (if the browser keeps the failed import, it reloads the page instead: the
e2e test decides).
- Created once per mount: `createChart(host, { autoSize: true, ... })` and one area series
  (`chart.addSeries(AreaSeries)`); `setData` when the points change (range switch, refetch);
  `chart.remove()` on unmount. Times are seconds (`ts / 1000`).
- **Live updates outside React.** An effect subscribes to the quote store for the symbol. Each
  notification marks the latest quote; a trailing throttle applies it at most every 250 ms. A
  pure helper decides the change: the quote's interval (`floor(ts / intervalMs)`) the same as
  the last point's → `series.update({ time: last.time, value })`; later → append
  `{ time: interval start, value }`; earlier → ignored, as `docs/api/rest.md` says (a client
  moves the last point to newer quotes only). That happens when the history is newer than the
  stored quote, for example while the socket reconnects; the next snapshot brings the chart
  and the price text together again (decided at the run report, 2026-12-17). Right after
  `setData`, the stored quote (if any) is applied at once by the same rule. Lightweight Charts
  spaces points evenly regardless of time, so adding a point per
  tick would squeeze the history; one point per interval keeps the spacing.
- **Look** (see `docs/design.md`): area series, line `accent` 2 px, fill from accent at 16 %
  opacity to transparent; horizontal grid lines in `line`, no vertical grid; system font 12 px
  in `ink-muted`; price scale on the right with the last value label; dashed crosshair;
  `localization.priceFormatter` with the `$1,234.56` formatter; time labels with
  `Intl.DateTimeFormat` in the browser's time zone (1D: hours, 1W/1M: day and month, 1Y: month
  and year); scrolling and zooming off (`handleScroll`, `handleScale` false) so a swipe scrolls
  the page on a phone; attribution logo off and a "Chart by TradingView" text link under the
  chart instead (decision 0016).
- **Crosshair label** above the chart: `subscribeCrosshairMove` writes the price and the
  date-time into a DOM node through a ref (`textContent`), and clears it when the pointer
  leaves. No React state.
- **Text alternative**: the page (not the lazy chunk) wraps the chart in a `<figure>` with a
  visually hidden `<figcaption>` built from the loaded points (first, last, change, low, high);
  the chart host is `aria-hidden`. It changes with the range and the history, never with ticks.

### 6. Rows link to the stock page
Desktop: the symbol cell's content (symbol and company name) is a wouter `<Link>`, stretched
over the whole row with an `::after` box (`<tr class="relative">`), so a click anywhere on the
row is a link click and the link's name is its text. Phone: the card's content is the link.
Rows stay memoized and keyed by symbol; the link adds no state, so ticks still re-render only
the price cells. A hover background (`paper`) on rows and cards; focus outline on the link.

### 7. Loading only what each screen needs
`build.manifest: true` in `apps/web/vite.config.ts`, so tests can find the chart's chunk (the
dynamic entry of `PriceChart.tsx`) and check it is not in the first download. The size spec
prints both numbers. A Playwright `@perf` spec on the production build (5181) checks that
Markets never requests that chunk and the stock page does.

### 8. Tests on their own ports, as before
`e2e/playwright.config.ts`: the `e2e` project's `testMatch` widens to `e2e/*.spec.ts` (adds
`e2e/stock-detail.spec.ts`); `@ui` specs in `e2e/ui/stock-detail.spec.ts`; the chunk spec in
`e2e/perf/`. History errors and slow answers through `page.route`; offline with
`context.setOffline`; the chart's code failing through `page.route` on its chunk. Unit tests mock
`lightweight-charts` (happy-dom has no canvas) with a fake chart and series that record
`setData` and `update` calls, and use a fixed time zone for date formatting.

## Packages

| Workspace | Package | Install as | Why |
|---|---|---|---|
| `apps/web` | `wouter` | `^3.13.0` (dependency) | Routing: matching, links and history for two screens plus a catch-all, at about 3 KB in the bundle (decision 0015) |
| `apps/web` | `lightweight-charts` | `^5.4.0` (dependency) | The price chart: canvas, crosshair, scales, live `update()`; loaded on demand (decision 0016) |
| `apps/web` | shadcn `tabs` component | copied in with `pnpm --filter @app/web exec shadcn add tabs`; no npm package | The range tabs. The `base-nova` item's file imports only `@base-ui/react/tabs`, `class-variance-authority` and `cn`, all already in `apps/web/package.json` |
| `apps/server`, root | none | | |

Checked with `pnpm view` and `shadcn view tabs` on 2026-12-17 (read-only; nothing installed):

- `wouter@3.13.0` (latest; Unlicense). Runtime dependencies `regexparam` `^3.0.0` and
  `use-sync-external-store` `^1.0.0` (1.7.0 resolves, peer `react ^16.8 || ^17 || ^18 || ^19`).
  Peer: `react >=16.8.0`. The web app's `react ^19.3.1` satisfies both; no `react-dom` peer.
- `lightweight-charts@5.4.0` (latest; Apache-2.0). One runtime dependency, `fancy-canvas`
  `2.1.0` (pinned, no dependencies of its own). No peer dependencies: it does not depend on React.
- `@base-ui/react@1.9.0`, installed, exports `@base-ui/react/tabs` with `Tabs.Root`, `List`,
  `Tab`, `Panel` and `Indicator`.

## Risks / Trade-offs

- [Vite's dev and preview servers might treat `/stocks/BRK.B` as a file because of the dot] →
  the deep-link e2e test uses `BRK.B`; if it fails, the fix is in `vite.config.ts`.
- [A browser may keep a failed dynamic import] → "Try again" falls back to a page reload; the
  e2e test for a failing chunk decides which one ships.
- [The history's past moves slightly with the live price between requests] → by design
  (decision 1); the shape is fixed and the movement is under 1 % within the cache lifetime.
- [The four ranges disagree with each other] → simulated data; written down in 0017.
- [First download grows] → the router and the page shell only; the size spec stays blocking.
  If it ends above 195 KB, the stock page shell can be lazy-loaded with the chart.
- [Stretched links on table rows] → `position: relative` on `<tr>` works in current Chrome,
  Safari and Firefox; the e2e test clicks the Sector cell to prove it.
- [The perf target with links in every row] → links add no state or listeners per tick; the
  `@perf` stress spec still runs.
- [Lightweight Charts asks for attribution] → a "Chart by TradingView" link under the chart;
  the library's license (Apache-2.0) and notice stay in the bundle's license comment.
- [Time zones in tests] → unit tests pass a fixed time zone; e2e checks the label's shape, not
  its exact hour.

## Migration Plan

Additive. Deploy the server first (the new endpoint is unused by older web builds), then the
web app. Rollback: the web app alone can go back; the endpoint can stay.
