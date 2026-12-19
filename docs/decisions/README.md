# Decisions

One note per real choice, with what we gave up. Template: `.claude/skills/decision-record`.

| # | Decision |
|---|---|
| [0001](0001-vite-react-spa-over-nextjs.md) | Vite + React SPA, not Next.js |
| [0002](0002-subscribe-to-prices-by-symbol.md) | Subscribe to prices by symbol, per connection, in memory |
| [0003](0003-evaluate-optimize-loop.md) | Stop the review-and-fix loop on progress, not a fixed count |
| [0004](0004-lean-list-over-tablecn-data-grid.md) | Lean stock list instead of tablecn's data grid |
| [0005](0005-orchestration.md) | Subagents for approval steps, workflow for build + evaluate; models per role |
| [0006](0006-spec-driven-with-openspec.md) | OpenSpec, installed in the project only |
| [0007](0007-parse-on-main-thread-validate-at-boundary.md) | Parse on the main thread, validate at the boundary |
| [0008](0008-cache-policy.md) | Cache by kind of data; never cache live prices |
| [0009](0009-quality-targets.md) | Quality targets (110+ FPS, frame budget, bundle, axe) |
| [0010](0010-tooling.md) | pnpm workspaces, TypeScript 7, Biome, Vitest |
| [0011](0011-written-contract-no-shared-code.md) | The apps share a written contract, not code |
| [0012](0012-price-socket-details.md) | Price socket: hello first, reject versions after the handshake, send only the latest value |
| [0013](0013-rest-paths-and-list-caching.md) | REST under `/api`, the stock list revalidated on every page load, CORS by hand |
| [0014](0014-list-owns-price-subscriptions.md) | The stock list owns its price subscriptions; price cells only read |
| [0015](0015-router-wouter.md) | Route with wouter, plus a small layer for scroll, list state and focus |
| [0016](0016-chart-lightweight-charts.md) | Draw the price chart with Lightweight Charts, loaded on demand |
| [0017](0017-price-history-endpoint.md) | Price history: one point per interval, anchored at the live price, kept in memory |
| [0018](0018-watchlist-store.md) | Keep the watchlist in a small store over localStorage, shown as a view of Markets |
| [0019](0019-server-build-shutdown-and-smoke-test.md) | Build the server with tsc, shut down with 1001, smoke-test two origins |
| [0020](0020-live-controls-universe-and-visible-rows.md) | Live controls: one 20,000-stock universe, gzip by hand, sampled batches, visible rows only |
| [0021](0021-price-sort-ranked-by-the-server.md) | Price sorting: the server ranks the stocks and sends the order once a second |
| [0022](0022-table-scrolls-on-desktop-and-dashboard-data.md) | Markets dashboard: only the table scrolls on desktop; each new datum travels with its rhythm |
| [0023](0023-keep-lightweight-charts.md) | Stock page: keep Lightweight Charts, not the full TradingView library |
| [0024](0024-one-stock-endpoint.md) | Stock page: one endpoint for a stock's details and range figures (2 calls instead of 5) |
| [0025](0025-hidden-tab-pause-and-quote-eviction.md) | Live prices: pause the stream in a hidden tab; forget quotes nobody reads or subscribes to |
