# Proposal: the Markets dashboard (design option D)

## Why

The user compared five designs for the stock list on a design canvas ("Stock list design
options", option D) and chose D: a market summary above the table, a sector row and filter,
more columns per stock, and a screen where only the table scrolls, so the summary and the
filters stay in view and the table grows with the window. Today the whole page scrolls, the
only overview is two breadth pills, and a row shows price and change only.

## What Changes

- **Only the table scrolls (desktop, 640 px and wider).** Markets fills the window; the table
  takes the height left under the header, toolbar, summary and filters (at least 220 px), and
  scrolls inside its own box with its header pinned. Resizing or zooming the window changes
  how many rows show. On a phone the page scrolls as today.
- **Summary strip** above the table: a breadth gauge (replaces the breadth pills), the top
  gainer and loser, and the 3 most active stocks by volume. **Sectors today**: one tile per
  sector with its average change % and how many of its stocks are up and down, best to worst.
  A **Hide summary** button folds both away so the table gets the room.
- **Stream settings panel.** The header keeps what a tester watches: Live, the stats readout and
  Pause. Stocks, Rows per tick and Updates per second move into a panel that slides in from the
  right, opened by a "Stream settings" button that shows the current values ("151 stocks ·
  10/s · 20 %"). The panel applies each change at once and closes with Escape or its close
  button. The breadth pills are replaced by the gauge.
- **Sector filter**: a "Sector" dropdown, a removable chip for the chosen sector, and the sector
  tiles and each row's sector chip set it too.
- **New columns**: Day range (low to high since the session began, a marker at the price and a
  tick at the previous close), 1D (a small line of the day), Volume and Market cap. Change % is
  shown as a pill. Volume and Market cap sort; volume sorts through the server's rank.
- **New data from the server (socket protocol v1 and REST, only adds):**
  - `GET /api/stocks`: each stock gains `marketCap` and `averageVolume`.
  - Quote gains optional `low`, `high` and `volume`; a `snapshot` quote also carries `spark`,
    the day's price at 32 points, so a row can draw its line without another request.
  - `config` gains `summary` (0 to 20,000) and a new `summary` message, once a second: per
    sector the count, advancing, declining and average change %; the top gainers and losers;
    the most active stocks by volume.
  - `rankBy` gains `"volume"`.
- **Simulation**: each stock gets a market cap and an average daily volume; volume builds up
  through the session, faster when the price moves; the server keeps each stock's session low
  and high.

## Capabilities

### Modified Capabilities
- `stock-list`: screen layout and table scrolling, summary strip, sector row and filter, new
  columns, sort by volume and market cap.
- `market-controls`: the breadth pills give way to the breadth gauge.
- `price-stream`: quote day fields, snapshot sparkline, `summary` message, rank by volume.
- `stock-catalog`: market cap and average volume.
- `market-simulation`: volume, session low and high, market cap.
- `live-quotes`: the client keeps the day fields, sparkline and latest summary.

## Impact

- `docs/api/socket.md`, `docs/api/rest.md`, new and updated examples; decision note 0022 (scroll
  container, data placement); `docs/design.md` (Markets layout).
- Server: universe, simulator, stocks route, socket connection and protocol.
- Web: `screens/Markets.tsx` and toolbar, `list/` (virtualizer, rows, cells), `market/` (schemas,
  client, quote store, summary store), new summary components.
- Tests: many e2e and perf tests scroll the window and must scroll the table instead.
- No new packages.
