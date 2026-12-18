# Proposal: live controls and a switchable stock count

## Why

The user compared the app with tablecn's data-grid rapid demo and wants the same live controls
(pause, rows per tick, an always-visible stats readout, market breadth) plus bigger stock counts
(up to 20,000) to test performance without restarting the server. Today the stock count is fixed
when the server starts (`STOCK_COUNT`, at most 5,000), the stats panel is hidden behind a toggle,
and the socket has no way to pause or thin out a connection's updates.

## What Changes

- **Server universe of 20,000 stocks.** The server always simulates 20,000 stocks: the 151 real
  names first, then the generated ones it already makes (stock *k* is the same at every size).
  `STOCK_COUNT` keeps one meaning, the size of the list a client gets when it does not ask for
  one (default 151), and its limit rises from 5,000 to 20,000.
- **`GET /api/stocks?count=N`** (1 to 20,000): the first *N* stocks. One `ETag` per list. The
  server gzips the list when the request accepts it (Node's own `zlib`, no package). Without
  `count`, the answer is the same as today.
- **Every symbol of the 20,000 can be subscribed**, whatever list size a client shows.
- **The simulator moves every stock on every step, in smaller steps.** Each price is just as
  volatile per second as today. More prices change per step, so "rows per tick" can reach 50 %
  at 60 ticks per second.
- **Socket protocol v1 additions (only adds):**
  - `config` gets optional `paused`, `rowsPerTick` (percent, 1 to 100) and `breadth` (the list size to
    count breadth over). `tickRate` stays required in every `config`, so an older server still
    accepts it (design decision 5).
  - A new server message `breadth`: advancing, declining and unchanged counts over the first *N*
    stocks, once per second, only to connections that asked for it.
  - Connections that never send the new fields behave exactly as today.
- **Web toolbar** (Markets screen):
  - Stocks 151 / 1,000 / 5,000 / 20,000, kept in the address as `?stocks=N`.
  - Pause/Resume.
  - Rows per tick 5 / 20 / 50 % (default 20 %).
  - Updates per second stays 1 / 10 / 30 / 60.
  - An always-visible stats readout: fps, p95 frame time, cells/s, messages/s.
  - Advancing/declining breadth pills.
  - Works at 375 px.
- **The "Stats" toggle and its floating panel are removed**, replaced by the readout.
- **Visible rows only, unchanged.** The list still subscribes only to the on-screen rows ±1
  screen (0002, 0014); there is no "stream all rows" switch. The README and a decision note say
  why this differs from tablecn, which updates rows held in memory.
- **Perf spec at 20,000 stocks, 60 ticks/s, 50 % rows per tick**, same targets (p95 frame work
  under 8 ms, no long frame over 50 ms). First JavaScript stays at or under 200 KB gzipped.
- **Docs:** README, `docs/design.md`, decision notes, Session 7 in `docs/ai-workflow.md`.

## Capabilities

### New Capabilities
- `market-controls`: the Markets screen's controls for the live stream and their effect: the stock
  count in the address, Pause/Resume, rows per tick, the stats readout and the breadth pills.

### Modified Capabilities
- `market-simulation`: universe of 20,000, `STOCK_COUNT` as the default list size (1 to 20,000),
  every stock moving each step with the same volatility per second.
- `stock-catalog`: the `count` query parameter, one `ETag` per list size, gzip, and the socket
  accepting the whole universe.
- `price-stream`: the `config` additions (pause, rows per tick, breadth), the `breadth` message,
  defaults that keep old clients unchanged.
- `live-quotes`: the client keeps pause, rows per tick and breadth size, re-sends them after a
  reconnect, and exposes the latest breadth without re-rendering prices.
- `stock-list`: the list follows the chosen size; the stats panel requirement is replaced by the
  readout; the stress requirement moves to 20,000 stocks at 50 % rows per tick.
- `watchlist`: saved stocks outside the chosen size are hidden and kept (scenario added).
- `navigation`: links between Markets and a stock page keep `?stocks=`.

## Impact

- `docs/api`: `rest.md` (`count`, gzip, `STOCK_COUNT`), `socket.md` (`config` fields, `breadth`),
  `README.md` settings table, new and changed examples. Protocol version stays 1.
- `apps/server`: universe, simulator constants, list route (count, cache per size, gzip), the
  connection (pause, sampling, breadth timer), config.
- `apps/web`: market client settings, stocks query per size, toolbar, stats readout, breadth
  pills, address handling; the stats panel and its session storage go.
- `e2e`: perf stress spec at 20,000, controls end to end, phone toolbar and axe.
- No new packages expected (gzip from `node:zlib`; controls from shadcn components already in
  the repo). Server CPU at 20,000 stocks and 60 steps/s is measured as part of the change.
