# 0021. Price sorting: the server ranks the stocks and sends the order once a second

Status: accepted · Date: 2026-12-18 · Revisits 0004 (sorting) and the `stock-list` rule that the
price columns are not sortable

## Context
The user wants to sort the list by Price, Change and Change %, with rows moving when their order
changes (OpenSpec change `price-sort`). The list holds 151 to 20,000 stocks, but a connection
subscribes only to the rows on screen ±1 screen (0014, 0020). The browser therefore knows live
prices for a few dozen rows; sorting by a live value needs all of them at one moment.

## Options
| | Cost at 20,000 stocks | Sorts correctly |
|---|---|---|
| A. Browser sorts by the prices it holds | none | No: rows off screen have old prices or none |
| B. Browser subscribes to every stock while sorting | about 600,000 quotes/s at 60 ticks/s and 50 % (0020) | Yes, but ends visible-rows-only |
| C. Server sends every price once a second, browser sorts | about 1 MB/s of JSON, 20,000 quotes parsed a second | Yes |
| **D. Server sends the order once a second (`rank`)** | 156 KB/s at 20,000, 1 KB/s at 151; 4.2 ms of server sorting a second | Yes |

How often rows move was the user's choice: every tick (unreadable at 60 ticks/s), every second,
or only on a "Re-sort" button. They chose every second.

## Decision
D. `config` gains `rankBy` and `rankCount`; the server sends `rank`, the symbols of the first
`rankCount` stocks in ascending order of the quote field, once every 1,000 ms (timing like
`breadth`). The web app reverses it for high to low, filters it by search and the watchlist
view, and builds its rows from it. The order is shared by every connection asking for the same
field and size within one simulator step.

## Trade-offs
- Prices update live and the order once a second, so two neighbouring rows can be out of order
  for up to a second. The user accepted this.
- Rows move under the pointer once a second; a click can land on a row that just moved.
- The order sits in the Markets screen's state. That is allowed: it is an order, not a price,
  and it changes at most once a second (rule 6 covers prices).
- Symbols, not positions, in the message: 156 KB instead of about 100 KB at 20,000, but the
  message does not depend on the list's order and needs no lookup table.

## When to revisit
If users need to click while a price sort runs (hold the order while hovering), or need many
clients sorting 20,000 stocks (send only the ranks around the visible window, or compress).

## Evidence
Measured on the developer's machine (2026-12-18, Node 22, scratch script over the server's
universe): the `rank` message is 1.0 KB at 151 stocks, 7.6 KB at 1,000, 38.9 KB at 5,000 and
156 KB at 20,000; sorting takes 0.03, 0.15, 0.95 and 4.2 ms.
