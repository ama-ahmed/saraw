# Proposal

## Why

The list shows every stock live, but nothing tells you how a stock got there. The brief asks for
a stock page with a price history chart, and the app has no routing yet, so a stock cannot be
linked to, reloaded or reached with Back. This is also where the first JavaScript budget (200 KB
gzipped, 176 KB used) meets its biggest risk: a chart library.

## What Changes

- **Server (`apps/server`)**
  - New `GET /api/stocks/{symbol}/history?range=1D|1W|1M|1Y`: one point per interval (5 min,
    30 min, 2 h, 1 day), oldest first, the last point being the interval still running at the
    current simulated price, so the chart and the live price agree.
  - The history is simulated: the same symbol, range and moment give the same answer, on every
    server start; the step between two given intervals never changes; prices stay at $0.01 or
    above, move by plausible steps and stay within a band around the current price.
  - `Cache-Control: public, max-age` per range: 60 s (1D), 5 min (1W), 15 min (1M), 1 h (1Y).
  - REST client errors get one rule (decision 0013's open follow-up): the path names a thing,
    so a symbol that is not in the universe, in any form, is `404 not_found`; query parameters
    are inputs, so a missing or unknown `range` is `400 bad_request`; checked in that order.
    Error messages say the real cause instead of "invalid URL" or "body could not be parsed".
  - No single-stock endpoint: the page takes name and sector from the stock list it already
    caches (below).
  - Additions only: protocol version 1, no socket change.
- **Web (`apps/web`)**
  - Routing with `wouter` (about 3 KB): `/` is Markets, `/stocks/{symbol}` the stock page, any
    other path a "Page not found" screen. Deep links and reloads work; Back from a stock
    returns to the list with its search, sort and scroll position. A lower-case symbol in the
    address is corrected to upper-case. Focus moves to the page heading after a navigation,
    and the tab title names the page.
  - Every list row (desktop) and card (phone) links to its stock page.
  - The stock page: back link, letter avatar, symbol, company name, sector, the live price
    with change, change percent and the flash (through `useQuote`, which subscribes to this
    one symbol as 0014 allows), range tabs (1D, 1W, 1M, 1Y, kept in the address as
    `?range=`), the chart, and a slot in the title row for feature 4's watchlist star (empty).
  - The chart uses TradingView Lightweight Charts, loaded on demand in its own chunk with the
    chart component, so the first download does not grow by it. It is an area chart in the
    accent color with a crosshair that shows the price and time under the pointer.
  - History is fetched with React Query (memory only, fresh as long as the server's
    `max-age`). Live prices never go into it: the chart listens to the quote store directly
    and, at most 4 times a second, moves its last point to the live price, adding a point
    when a new interval starts. React does not re-render for a tick.
  - States: loading (chart placeholder), history failed (retry), stock not found, chart code
    failed to load (retry), offline. A 375 px phone layout. A text alternative for the chart:
    first and last price, change, low and high over the range.
  - `docs/design.md` gets a stock page section (in this proposal).
- **Contract (`docs/api`)**: `rest.md` documents the history endpoint, its headers and the
  error rule, with a response example; the error table and its order are updated.
- **Tests**
  - Example tests on both sides for the history response and the errors.
  - Server: deterministic, ends at the live price, above zero, within its band, spacing and
    counts, range validation, unknown symbols, headers, the error order.
  - Web: history schema and fetch, the router, the page's states, the chart's live updates
    (no React render per tick), the text alternative, the list keeping its place.
  - Playwright: list to stock and back, a deep link (`BRK.B`), a range switch, an unknown
    symbol and an unknown path, a live price on the stock page, `@ui` screenshots with axe at
    both sizes, and the size spec showing the chart in its own chunk, fetched only on a stock
    page.

## Capabilities

### New Capabilities

- `price-history`: the server's simulated price history per stock and range over REST: shape,
  spacing, determinism, agreement with the live price, bounds, validation and caching.
- `stock-detail`: the stock page in the web app: stock facts, live price, range tabs, the
  chart and its live updates, states, layout, accessibility and loading the chart on demand.
- `navigation`: the web app's addresses: which path shows which screen, links, deep links,
  Back, unknown paths, focus and the tab title after a navigation.

### Modified Capabilities

- `stock-catalog`: "REST errors use the documented shape" gains the rule for path and query
  parameters and the order of checks.
- `stock-list`: two additions: rows link to the stock page, and the list keeps its place when
  you come back.

## Impact

- **Code**: `apps/server/src/rest/` (history route, error mapping), a new history module in
  `apps/server/src/market/`, `apps/server/src/protocol/`; `apps/web/src/` (router, stock page,
  chart, history query and schema, row links), `apps/web/src/market/protocol/`; `e2e/`.
- **Contract**: `docs/api/rest.md`, new `docs/api/examples/rest/get-api-stocks-symbol-history.json`.
- **Packages** (web only, after approval): `wouter`, `lightweight-charts`; the shadcn `tabs`
  component (code copied in, on the Base UI package already installed).
- **Decisions**: new notes for the router (0015), the chart library (0016) and the history
  endpoint with its caching (0017, amends 0008: history is not saved to disk); 0013 updated
  with the error rule.
- **Not touched**: socket messages, the simulator's live behavior, the watchlist (feature 4).

## Decisions to confirm

1. **Router: `wouter`** (5.8 KB gzipped for the whole package, measured with bundlejs; less
   once tree-shaken). React Router (73 KB) or TanStack Router (36 KB) would eat most of the
   24 KB left under the budget; a hand-rolled router would save 2 to 3 KB but we would own
   link clicks, modifier keys and history ourselves.
2. **Chart: Lightweight Charts** (65 KB gzipped, loaded on demand, Apache-2.0 with a
   TradingView credit under the chart). Built for prices: crosshair, price scale, live
   `update()`. uPlot is a third of the size and faster, but we would hand-write the crosshair
   label and touch handling; Recharts (178 KB, SVG through React) re-renders per update.
3. **Errors: path → 404, query → 400**, path checked first (above).
4. **No single-stock endpoint.** A deep link reads the cached stock list (2.3 KB gzipped at 151
   stocks, 32 KB at 5,000) instead of a new endpoint.
5. **History stays in memory**, not on disk (0008 said 1W to 1Y were saved). A cached
   history is cheap to fetch again and saving it would need the restore checks the list has.
   Offline, the stock page shows the name from the cached list and says the chart needs a
   connection.
6. **The chart's last point follows the live price on every range**, and a point is added per
   interval (every 5 min on 1D). One point per second would squeeze the 1D history: Lightweight
   Charts spaces points evenly, not by time.
