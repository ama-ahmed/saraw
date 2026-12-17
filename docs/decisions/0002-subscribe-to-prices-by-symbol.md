# 0002. Subscribe to prices by symbol, per connection, in memory

Status: accepted · Date: 2026-12-17

## Context
The earlier prototype (`stocks/`, kept as reference) sent row indices (`startIndex`,
`endIndex`) and the server pushed that slice every 100 ms. We found three problems:
- The client indexed into the slice it received, the server into the full list, so rows
  shifted under the user.
- The window grew with scroll depth: asking for rows 2000-2015 returned 2,026 rows
  (`endIndex + startIndex + buffer`). The buffer itself (0-50 giving 61 rows) was fine.
- The detail page opened its own socket, never sent a viewport, and so never updated for any
  stock with an id above 61.

## Options
- A. Push every stock to every client. Stateless, but data grows with the stock count.
- B. Viewport by row index (the prototype). Breaks as soon as the list is sorted or filtered.
- C. Subscribe by symbol over one shared socket; the server keeps a set of symbols per
  connection and pushes batched changes at the connection's tick rate.

## Decision
C. Messages are documented in `docs/api/socket.md` (see 0011 and the `market-data-contract`
skill).
The server sends a snapshot immediately on every subscribe. The client reference-counts
subscriptions, so the list, detail page and watchlist can watch the same symbol.

## Trade-offs
| | A | B | C |
|---|---|---|---|
| Server state | None | Per connection | Per connection |
| Survives sort, filter, search | Yes | No | Yes |
| Bandwidth at 5,000 stocks | High | Low | Low |
| Same mechanism for list, detail, watchlist | Yes | No | Yes |

Saving the viewport in a database: no. Scroll position is temporary UI state; the
subscription lives only as long as the connection, and the client resends it on reconnect.

## When to revisit
With several server instances, subscriptions stay per connection; fan-out would go through
a pub/sub layer (for example Redis) instead of one in-process simulator.
