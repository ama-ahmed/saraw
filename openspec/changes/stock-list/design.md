# Design

## Context

- Feature 1 left a web market layer with no UI: one `MarketSocket` outside React, a quote store
  flushed once per animation frame, reference-counted `retain`/`release` coalesced per task,
  `useQuote`, `useConnectionState`, `useMarket().setTickRate` (`apps/web/src/market/`). The
  page is a placeholder (`apps/web/src/App.tsx`). No Tailwind, no shadcn components yet
  (the shadcn CLI is pinned in `apps/web`).
- The server has `GET /health`, the price socket and a universe of 151 stocks (up to 5,000 with
  `STOCK_COUNT`) with symbol, name, sector and reference price (`apps/server/src/market/`).
- Fixed by earlier decisions: our own lean list on TanStack Virtual and shadcn/ui (0004);
  subscribe by symbol (0002); catalog in React Query, persisted 24 h, never live prices
  (0008); quality targets (0009); written contract, no shared code (0011).
- The look is approved in `docs/design.md` (tokens, layout, states, copy).
- A Vite dev server and an API server from this repo are already running on 5173 and 8080,
  started outside these sessions. Tests must neither use nor stop them.

## Goals / Non-Goals

**Goals:**
- A tick costs work proportional to the visible rows whose price changed: no list render, no
  row-shell render, no React Query activity.
- Subscription traffic bounded by the 150 ms throttle, whatever the scroll speed.
- Every requirement in `specs/` checkable by a test: unit tests next to the code, Playwright
  for what needs a browser.

**Non-Goals:**
- Rows linking to a detail page (feature 3), the watchlist (feature 4), dark theme.
- Sorting by price or change: the list subscribes to at most about three screens of rows, so
  it does not know the other prices, and a live price sort would reorder rows up to 60 times a
  second. A server-side "top movers" order could come later as its own endpoint.
- Response compression and CORS preflight: the only REST call is a simple `GET`. A deployed
  server sits behind a proxy that compresses.
- A web font (system font, see `docs/design.md`).

## REST endpoints (protocol version 1, additions only)

No socket message changes. contract-agent writes the exact document; it is the reference if
anything here disagrees.

| Method and path | Response | Notes |
|---|---|---|
| `GET /api/stocks` (**new**) | `200 { "stocks": [ { "symbol", "name", "sector" } ] }` | One entry per stock in the universe; order not significant (the web app sorts). `ETag`, `Cache-Control: no-cache`; `If-None-Match` with the current tag gives `304` and no body |
| any unknown path under `/api` | `404 { "code": "not_found", "message" }` | REST error shape from `docs/api/README.md` |
| any failure under `/api` | `500 { "code": "internal_error", "message" }` | No stack trace in the body |
| `GET /health` | unchanged | Stays at the root: infrastructure, not called by the web app |

`CORS_ORIGIN` (server setting): an origin such as `https://app.example.com`. When set, REST
responses carry `Vary: Origin`, and `Access-Control-Allow-Origin: <origin>` when the request's
`Origin` equals it. An invalid value stops the server at start.

## Decisions

### 1. REST lives under `/api`; `/health` stays at the root
The dev proxy already forwards `/api` unchanged and the web app calls the same path on any host
(`VITE_API_URL` or the page origin, plus `/api/stocks`). Alternative: no prefix and a proxy
rewrite in development; rejected because the web app would call different paths in development
and production. `/health` is for infrastructure, so it stays where load balancers expect it;
moving it would be a breaking change for no gain.

### 2. The list: React Query, persisted, revalidated once per page load
- Query key `['stocks']`, `staleTime` 1 h, `gcTime` 24 h, no refetch on window focus, one retry
  (so the error state appears within seconds, not after React Query's default three).
- Persisted to `localStorage` with the TanStack persister: `maxAge` 24 h, `buster` = the app's
  version (a build-time constant from `apps/web/package.json`), and only the `['stocks']` query
  dehydrated (a whitelist, so nothing else, and never a price, is stored).
- After the cache is restored, the stocks query is invalidated once: the cached rows show at
  once and the list is fetched again in the background. With the `ETag` this is a `304` with no
  body in the normal case.
- **Amends 0008** ("fresh for 1 h"). Why: a browser that loaded 151 stocks would keep showing
  them for up to an hour after the server restarts with `STOCK_COUNT=5000`, which is exactly
  what a reviewer stress-testing the list does. Alternatives: keep 1 h (stale list, confusing
  stress test); put a universe id in `hello` and invalidate on change (touches the socket
  contract for a REST concern).
- The server computes the body and its `ETag` (a hash of the body) once at start. The universe
  is deterministic, so the tag is stable across restarts and changes with the universe.

### 3. `CORS_ORIGIN` without a package
An `onRequest` hook on `/api` routes adds `Vary: Origin` and, for an exact origin match,
`Access-Control-Allow-Origin`. The value is parsed with `new URL()` at start and must be a bare
origin. Only simple `GET` requests cross origins: the browser's HTTP cache adds
`If-None-Match` itself, which needs no preflight. Alternative: `@fastify/cors` (handles
preflight and lists of origins); one more dependency for a feature we do not use yet.

### 4. Styling: Tailwind v4 and shadcn/ui on Base UI, tokens from `docs/design.md`
- Tailwind through its Vite plugin; shadcn initialized with its default base (Base UI) and CSS
  variables; the theme variables set to the design tokens (light only), plus app tokens
  (`--gain`, `--loss`, their tints, `--warn`, one pair per sector).
- Components: `button`, `input-group`, `toggle-group`, `native-select` (phone sort: the OS picker
  and no JavaScript), `badge`, `skeleton`, `alert`, `tooltip`, `table`, `empty`. The orchestrator
  runs `shadcn init` and `shadcn add` at install time, because they install packages; builders
  then edit the copied files like any other code.
- The list surface uses `overflow: clip` for its rounded corners, not `overflow: hidden`, which
  would break the sticky table header.

### 5. Virtualization: window scrolling, fixed row heights, real table semantics
- `useWindowVirtualizer`: the page scrolls, so the phone's address bar collapses.
- Fixed sizes from the design: 60 px rows at 640 px and wider, 68 px cards below, chosen with
  `matchMedia`. No measuring, so no layout reads while scrolling. Small render overscan (about 4
  rows); subscriptions are decided separately (decision 6).
- Desktop: a real `<table>` with a sticky `<thead>`; `<tbody>` holds a top spacer row, the
  rendered rows and a bottom spacer row (spacers `aria-hidden`). `aria-rowcount` on the table
  (stocks + 1), `aria-rowindex` on each row (header 1, stocks from 2). We do not set
  `display: grid` on table parts, which drops table semantics in some browsers.
- Phone: a `<ul>` with top and bottom padding and `aria-setsize`/`aria-posinset` on each `<li>`.
- Rows are memoized and keyed by symbol. The row shell never reads quotes; the price, change and
  change-percent cells read them with `useQuote(symbol, { retain: false })`.

### 6. The list owns its subscriptions: a window with hysteresis and a 150 ms throttle
- A hook takes the symbols in display order and the virtualizer's visible range
  `[first, last]` (without overscan). With `n = last − first + 1`, the window is
  `[first − n, last + n]`, clamped to the list.
- Nothing happens while the visible range stays inside the current window and the order is
  unchanged. Otherwise a new window is computed. Updates go through a throttle: the first runs at
  once (leading), then at most one per 150 ms, and the last state always runs (trailing).
- Applying a window means calling `retain` for symbols that entered and `release` for symbols
  that left, in one task. `MarketSocket` already coalesces these into one `unsubscribe` followed
  by one `subscribe`. Unmount releases everything.
- Search, sort or a new list change the order; they go through the same throttle.
- **Why price cells do not retain:** if every mounted cell retained its symbol, each row
  entering or leaving during a fast scroll would send a message at once (up to one per frame),
  and the throttle could not hold. Alternatives considered: cells retain (simplest, unthrottled
  traffic); a debounce (no leading edge, so the first view and every stop would wait).
- `useQuote(symbol, { retain: false })` subscribes to the quote store only. The default (`retain`
  on) is unchanged for the detail page and watchlist to come.

### 7. Price flash with the Web Animations API
- The price cell keeps its element and its previous price in refs. When the price changes it
  cancels its previous animation and calls `element.animate()` from the gain or loss tint to
  transparent over 700 ms (ease-out). Tint colors are read from the CSS variables once.
- Skip conditions are read at the moment of the change, not as React state, so they never
  re-render cells: `prefers-reduced-motion` (a `matchMedia` read), the connection state
  (`socket.getState()`), scrolling (the virtualizer's `isScrolling`, exposed through a ref), and
  no previous price (first value, or a row that just mounted).

### 8. Search and sort on the client
- Derived with `useMemo` from the cached list: a lowercase haystack (`symbol name`) per stock,
  and two orders computed once per list (symbol; sector then symbol). Descending symbol is the
  reverse; descending sector reverses the sectors and keeps symbol order inside each.
- The search text goes through `useDeferredValue`, so typing stays responsive at 5,000 rows.
- State stays in the component (not in the URL); it is not part of any requirement.

### 9. Updates-per-second control and the stats panel
- `MarketSocket` exposes the tick rate in effect (set, else `hello`'s, else none) with a
  subscribe function; `useTickRate()` reads it. The control is a single-value `ToggleGroup`;
  picking a value calls `setTickRate`, and deselecting is ignored.
- Counters live in the market layer: `MarketSocket` counts every received message before
  decoding; `QuoteStore` counts each symbol it notifies in a flush. Plain numbers, no listeners.
- The panel samples the counters once per second and shows the deltas; frames per second come
  from a `requestAnimationFrame` loop that runs only while the panel is shown. Only the panel
  re-renders, once per second. Its on/off state is kept in `sessionStorage`.

### 10. States, banners and errors
- The chip reads `useConnectionState()`. Banners need the offline reason (browser offline or
  version refused), which `MarketSocket` now exposes with the state.
- An error boundary (a small class component; no package) wraps the list area. "Try again"
  resets it and refetches the list.
- `apps/web/package.json` gets a `version` field (0.2.0 for this feature), defined at build time
  as the cache buster.

### 11. Dev and preview servers can point at any API port
`apps/web/vite.config.ts` reads `API_PROXY_TARGET` (default `http://127.0.0.1:8080`) for both
`server.proxy` and `preview.proxy` (`/api`, and `/ws` with WebSocket upgrade). Not a `VITE_`
variable, so it never reaches the browser. This is what lets Playwright run its own copies.

### 12. Playwright in `e2e/`, on its own ports
- `e2e/playwright.config.ts` starts four servers, binds them to `127.0.0.1` with
  `--strictPort`, and never reuses an existing server (`reuseExistingServer: false`), so a busy
  port fails loudly instead of testing someone else's server:

  | Server | Command (from the repository root) | Port |
  |---|---|---|
  | API, default universe | `PORT=8180 pnpm --filter @app/server start` | 8180 |
  | API, stress universe | `PORT=8181 STOCK_COUNT=5000 pnpm --filter @app/server start` | 8181 |
  | Web, dev server → 8180 | `API_PROXY_TARGET=http://127.0.0.1:8180 pnpm --filter @app/web exec vite --host 127.0.0.1 --port 5180 --strictPort` | 5180 |
  | Web, production build → 8181 | `pnpm --filter @app/web build && API_PROXY_TARGET=http://127.0.0.1:8181 pnpm --filter @app/web exec vite preview --host 127.0.0.1 --port 5181 --strictPort` | 5181 |

- Projects: `e2e` (desktop 1280 x 800, base URL 5180), `ui` (`@ui`, sets its own viewports,
  base URL 5180), `perf` (`@perf`, base URL 5181, one worker, no retries).
- Root scripts, added by the orchestrator at install: `pnpm e2e` runs the `e2e` and `ui`
  projects; `pnpm e2e:perf` runs `perf` on its own, so other tests never compete with it for
  CPU. Both set `PLAYWRIGHT_BROWSERS_PATH=0`, so the browser lives in `node_modules` even outside
  Claude Code. `pnpm typecheck` also checks `e2e/` (its own `tsconfig.json`). Chromium is
  installed with `pnpm exec playwright install chromium`.
- Specs use roles and names, poll live data (`expect.poll`, `toHaveText` with a timeout), never
  fixed sleeps. Socket failures are simulated with `page.routeWebSocket`; offline with
  `context.setOffline`; REST failures with `page.route`. Frames sent and received are read
  with `page.on('websocket')`.

### 13. How the perf spec measures
- Setup: page at 5181 (production build, 5,000 stocks); pick 60 in the updates control; wait
  for prices.
- Run: 10 s. First 5 s still at the top; then 5 s scrolling with `window.scrollBy` on every
  animation frame, about 2,000 px per second.
- Frame work: an in-page `requestAnimationFrame` loop records the frame's timestamp and posts a
  `MessageChannel` message; when the message arrives (after that frame's rendering work), frame
  work = `performance.now()` − timestamp. Pass: p95 under 8 ms.
- Long animation frames: `PerformanceObserver({ type: 'long-animation-frame' })`. Pass: none over
  50 ms.
- Load check: WebSocket frames received during the run, counted with Playwright's
  `framereceived`. Pass: at least 50 per second on average, so a broken tick rate cannot make
  the test pass trivially.
- Printed every run: p50, p95 and max frame work, long-frame count and max, messages per
  second, and the stats panel's rows updated per second.

### 14. First-download size
An `@perf` spec reads `apps/web/dist/index.html` (from the preview server's build), gzips (level
9) the entry script and every `modulepreload` script, prints the total and fails above 200,000
bytes. Chunks loaded later (the chart in feature 3) are not counted.

### 15. Measurements and test fixes from feature 1
- Server CPU: an `apps/server` test runs the app in process with a 5,000-stock universe, one
  WebSocket client subscribed to 1,000 symbols at 60 ticks/s for 3 s, and reads
  `process.cpuUsage()`. The client's parsing runs in the same process, so the number is an upper
  bound. It is printed and must stay under 50 % of one core.
- Decode: an `apps/web` test decodes a 1,000-quote `quotes` message 200 times, prints the median
  and fails above 2 ms.
- The orchestrator copies both numbers into decisions 0012 and 0007.
- Test fixes: dispose `MarketSocket`s in `clientExamples.test.ts`; the restart test in
  `marketSocket.test.ts` stays inside the connect timeout; the example shape checks in both apps
  tell integers from floats; the real-socket rate test counts over the measured elapsed time
  instead of a fixed 1 s window; an app-level "prices move without clients" test.

### Decision notes
Written by the orchestrator with the contract, for approval at the same gate: **0013** REST
paths, list caching and CORS (decisions 1 to 3; amends 0008), **0014** the list owns its price
subscriptions (decision 6).

## Packages

Names and versions are confirmed by contract-agent against the registry at the contract step;
nothing is installed before the user approves.

| Workspace | Package | Kind | Why |
|---|---|---|---|
| `apps/web` | `@tanstack/react-virtual` | dependency | Renders only the rows in view (0004) |
| `apps/web` | `@tanstack/react-query` | dependency | The stock list cache (0008) |
| `apps/web` | `@tanstack/react-query-persist-client` | dependency | Persists that cache with a buster, a max age and a whitelist |
| `apps/web` | `@tanstack/query-sync-storage-persister` | dependency | `localStorage` storage for the persister |
| `apps/web` | `tailwindcss`, `@tailwindcss/vite` | dev dependency | Styling; required by shadcn/ui |
| `apps/web` | the shadcn/ui runtime (expected: `@base-ui/react`, `class-variance-authority`, `clsx`, `tailwind-merge`, `lucide-react`, `tw-animate-css`) | dependency | Whatever `shadcn init` and `shadcn add` install for the components in decision 4; contract-agent lists the exact set |
| repository root | `@playwright/test` | dev dependency | End-to-end, screenshot and performance specs |
| repository root | `@axe-core/playwright` | dev dependency | Accessibility checks inside the `@ui` specs |
| `apps/server` | none | | |

## Risks / Trade-offs

- [The headless proxy passes while the real 120 Hz target fails] → The user measures FPS by
  hand on the 120 Hz Mac and records it in 0009 before the change is archived.
- [Base UI's tooltip and floating layer push the first download toward 200 KB] → The size spec
  fails the run; the fallback is a visible description instead of a tooltip. The phone sort
  already uses a native select.
- [Writing a 5,000-stock list to `localStorage` (~300 KB) blocks the main thread for a few
  milliseconds] → It happens once after the fetch, before the perf run starts; the long-frame
  check would catch it otherwise.
- [A 5,000-stock response is ~300 KB uncompressed] → Fine on localhost; revalidation is a 304
  after the first load; compression is a deployment concern (non-goal).
- [Spacer rows inside `<tbody>` and sticky headers behave differently across browsers] → `@ui`
  screenshots at both sizes; Chromium only for now.
- [Four servers start for every Playwright run, including a production build] → A few seconds
  with Vite 8; the perf project runs on its own.
- [Something else holds 5180, 5181, 8180 or 8181] → `--strictPort` and no reuse: the run fails
  with the port named, and the ports can be changed in one place in the config.

## Migration Plan

Additions only. Deploy the server first (new endpoint), then the web app. Rollback: redeploy the
previous web app; the endpoint can stay.

## Open Questions

None.
