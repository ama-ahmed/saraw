# Design: sort the list by price, change and change %

## Context

The list holds up to 20,000 stocks, but a connection only subscribes to the rows on screen ±1
screen (0014, 0020). The browser therefore knows live prices for a few dozen rows, not all of
them. Sorting by a live value needs every value, at the same moment.

## Goals / Non-Goals

- Goal: sort by Price, Change and Change % at every list size (151 to 20,000), both directions,
  with rows moving to their new place about once a second.
- Goal: no change for clients that never ask for it, and no new packages.
- Non-goal: rows reordering on every tick. At 60 ticks/s rows would never stay still long
  enough to read or click (the user chose once a second).
- Non-goal: sorting by more than one column.

## Decisions

### 1. The server sends the order (decision note 0021)

| Option | Cost at 20,000 stocks | Correct? |
|---|---|---|
| A. Browser sorts by the prices it holds | none | No: rows off screen have stale or no prices |
| B. Browser subscribes to every stock while sorting | ~600,000 quotes/s at 60 ticks/s and 50 % (0020) | Yes, but breaks visible-rows-only |
| C. Server sends a full price snapshot once a second, browser sorts | ~20,000 quotes/s, ~1 MB/s of JSON | Yes |
| **D. Server sends the order once a second** | one list of symbols, ~160 KB/s at 20,000, ~1.2 KB/s at 151 | Yes |

D: the server already holds every price in typed arrays, and sorting 20,000 numbers takes a few
milliseconds. The rank of one `(rankBy, rankCount)` is computed at most once per simulator step
and shared by every connection that asks for it.

### 2. Protocol shape

`config` gets two optional fields, checked with the rest (all or nothing):

- `rankBy`: `"price"`, `"change"` or `"changePercent"`. Default `"price"`.
- `rankCount`: integer 0 to 20,000, the first *N* stocks of the universe (the stocks of
  `GET /api/stocks?count=N`). `0` turns ranking off. Default `0`.

The new server message:

```json
{ "type": "rank", "by": "price", "count": 3, "symbols": ["F", "T", "AAPL"], "ts": 1734500000000 }
```

- `symbols`: every one of the `count` stocks once, in **ascending** order of `by`, ties in
  symbol order (A to Z, by UTF-16 code units). The browser reverses it for high to low. One
  order serves both directions.
- `by` values are the values a quote of that stock would carry at `ts`: `price`, `change`,
  `changePercent` (cents, so two stocks at the same cent tie).
- Timing mirrors `breadth`: the first one within 1 second after a `config` changes `rankBy` or
  `rankCount` to a non-zero value, then one every 1,000 ms; none while paused (the next within
  1 s of the resume); skipped while the connection is over the slow-client threshold; none
  after `rankCount` 0. A client ignores a `rank` whose `by` or `count` is not what it last
  asked for.
- Symbols, not positions: a position would tie the message to the list's order; symbols are
  what the client already keys everything by. At 20,000 stocks a `rank` is about 160 KB.

### 3. Web: sort keys and the order

- `SortKey` gains `price`, `change` and `changePercent`. Desktop headers become `SortHeader`
  buttons. A numeric header's first press sorts `desc` (high to low), the next `asc`; the text
  headers keep `asc` first.
- The market client sends `rankBy` and `rankCount` with its stream settings (one `config` with
  every field, re-sent after a reconnect). Markets sets `rankCount` to the list size when the
  sort key is numeric, `0` otherwise and on unmount.
- A latest-rank store outside React (like the breadth store), read with `useSyncExternalStore`.
  Markets turns the symbols into positions of its stock index and builds the rows from that
  order (filtered by search and the watchlist view, reversed for `desc`). This is an order, not
  a price: it changes at most once a second, so it may live in Markets' state; prices stay in
  the quote store (rule 6).
- Before the first `rank` of the chosen key arrives, and while paused or offline, the rows keep
  the order they had. Stocks of the list missing from the `rank` (an older server sends none at
  all) go after the ranked ones in symbol order.
- The subscription window follows the rows as it does today; when rows move, the on-screen
  symbols change and the window subscribes to the new ones.

### 4. Kept view

`isSort` accepts the new keys, so a restored Markets view keeps a price sort.

## Packages

None.

## Risks / Trade-offs

- **Up to a second out of order.** Prices update live, the order once a second. Documented in
  the spec; the user chose this over freezing the list.
- **160 KB a second at 20,000.** Only while a price sort is on, only for that connection. At
  151 stocks it is about 1.2 KB.
- **Rows move under the pointer.** A click can land on a row that just moved. Accepted for
  now; "hold the order while hovering" is a possible follow-up.
