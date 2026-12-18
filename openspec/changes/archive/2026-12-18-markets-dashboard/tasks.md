# Tasks

Owners: **Contract** = `docs/api/`, `docs/decisions/`, `docs/design.md` and this change's files.
**Backend** = `apps/server/` only. **Frontend** = `apps/web/` only. **Tests** = test files and
`e2e/` only. Lighter run, as in Session 8: one builder per app in parallel, then tests, then one
review round. No package is installed. Never use ports 5173 or 8080. The contract wins over the
design if they differ.

## 1. Contract

- [x] 1.1 `docs/api/rest.md`: Stock gains `marketCap` and `averageVolume` (types, meaning,
  "simulated"). Update `examples/rest/get-api-stocks.json`.
- [x] 1.2 `docs/api/socket.md`: Quote gains optional `low`, `high`, `volume`, and `spark` (snapshot
  only, 32 prices, last = `price`); `config` gains `summary` (0 to 20,000) in the all-or-nothing
  rules, defaults, limits and "After a disconnect"; the `summary` message (fields, ordering,
  timing like `breadth`, paused, slow client, late messages); `rankBy` gains `"volume"`. New
  examples `client/config-summary.json`, `server/summary.json`; update `server/snapshot.json`
  and `server/quotes.json` with the new fields. Verify: additions only.
- [x] 1.3 Decision 0022 (scroll container on desktop, page scroll on a phone; where each new
  datum travels), with the `decision-record` skill; index updated.
- [x] 1.4 `docs/design.md`: the Markets layout of option D (header, stream settings panel, summary
  strip, sector row, filter bar, table columns, Hide summary, desktop and phone), replacing the
  toolbar layout and the breadth pills.

## 2. Backend

- [x] 2.1 Universe: `marketCap` and `averageVolume` per stock (approximate real figures for the
  151 real stocks, seeded for generated ones), in the stock list and its ETag/gzip.
- [x] 2.2 Simulator: volume per step, session low/high in typed arrays, `quote()` carries them,
  `spark(index)` from the 1D history downsampled to 32; `summary(n)` memoized per step like
  `rank`; `rank` by `volume`. Unit tests for every `market-simulation` scenario and the cost.
- [x] 2.3 Socket: snapshot quotes with `spark`; `config.summary` and the summary timer like
  breadth; protocol schemas; example tests list the new examples. Tests for every
  `price-stream` scenario of this change.

## 3. Frontend

- [x] 3.1 Market client: quote schema with the optional day fields and `spark`; the quote store
  keeps the last `spark`; `summary` setting, schema and latest-summary store; `rankBy` volume.
  Tests for the `live-quotes` scenarios.
- [x] 3.2 Layout: Markets as a full-height column on desktop, the table box with the element
  virtualizer and sticky header, the window virtualizer on a phone; on-screen range,
  subscription window, flash pause and scroll restore read the active scroller. Tests for "Only
  the table scrolls on desktop", "Only the visible rows exist" and "The list keeps its place".
- [x] 3.3 Summary strip, Sectors today, Hide summary (persisted), Sector filter (dropdown, chip,
  row sector button, count), breadth pills removed. Tests for those requirements.
- [x] 3.5 Stream settings panel: add shadcn's `sheet` with the pinned CLI
  (`pnpm --filter @app/web exec shadcn add sheet`, no new package), move Stocks, Rows per tick
  and Updates per second into it, the header button with the current values. Tests for
  `market-controls` "Stream settings panel" and the existing control scenarios through the panel.
- [x] 3.4 Columns: Sector chip, Change % pill, Day range, 1D, Volume, Market cap; sort by volume
  (rank) and market cap (static). Tests for "Day range, 1D, volume and market cap" and "Desktop
  table and phone cards".

## 4. Tests

- [x] 4.1 Update every e2e and perf test that scrolls the window on desktop to scroll the table
  box; e2e for the new requirements; `@ui` screenshots and axe for desktop and phone.
- [x] 4.2 `pnpm e2e:perf`: the stress run at 20,000 stocks still has p95 frame work under 8 ms
  and no long frame over 50 ms with the new columns; first JavaScript still at most 200 KB gzip.

## 5. Wrap-up

- [x] 5.1 README (Markets section, screenshot, decisions table), Session 9 log, archive.
