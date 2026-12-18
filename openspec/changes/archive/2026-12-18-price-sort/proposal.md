# Proposal: sort the list by price, change and change %

## Why

The user wants to sort the stock list by Price, Change and Change %, and wants rows to move
when their order changes: if the first stock's price falls below the second's, they swap.
Today the price columns are deliberately not sortable (`stock-list`, "Sort"). The browser only
holds live prices for the rows on screen ±1 screen (decision 0014, 0020: visible rows only, up
to 20,000 stocks), so it cannot rank the whole list by itself.

## What Changes

- **The server ranks, the browser shows.** The server already holds every price. On request it
  sends the order of the first *N* stocks by price, change or change % once a second, the same
  way it sends market breadth. The browser applies that order to its list.
- **Socket protocol v1 additions (only adds):**
  - `config` gets optional `rankBy` (`"price"`, `"change"` or `"changePercent"`) and
    `rankCount` (0 to 20,000, `0` = off, the default).
  - A new server message `rank`: the symbols of the first `rankCount` stocks in ascending order
    of `rankBy`, ties in symbol order, once every 1,000 ms; none while paused.
  - Connections that never send the new fields behave exactly as today.
- **Web, desktop:** the Price, Change and Change % headers become sort buttons. The first press
  sorts high to low, the second low to high. `aria-sort` follows.
- **Web, phone:** the sort select gets "Price, high to low / low to high", "Change, …" and
  "Change %, …".
- **Rows move once a second** (the user's choice), when a new order arrives. Prices still update
  live in between, so for up to a second two neighbouring rows can be out of order. While the
  stream is paused or offline, the order stays as it was.
- The chosen sort is kept with the rest of the Markets view (search, sort, scroll) and in the
  watchlist view, which filters the ranked list.
- Symbol and sector sorting are unchanged, and the default stays symbol A to Z.

## Capabilities

### Modified Capabilities
- `price-stream`: `config` settings `rankBy` and `rankCount`; the `rank` message.
- `live-quotes`: the client sends the rank settings with the other stream settings and keeps
  the latest rank.
- `stock-list`: the price columns become sortable and the rows follow the server's order.

## Impact

- `docs/api/socket.md` and two new examples; decision note 0021.
- `apps/server/src/socket/connection.ts`, `market/simulator.ts`, `protocol/`.
- `apps/web/src/market/` (client, schemas, a rank store), `list/order.ts`, `list/StockList.tsx`,
  `screens/Markets.tsx`, `screens/Toolbar.tsx`.
- No new packages.
