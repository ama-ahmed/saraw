# 0014. The stock list owns its price subscriptions; price cells only read

Status: accepted · Date: 2026-12-17

## Context
The list is virtualized (0004) and subscribes to prices by symbol (0002). The rule from the
`live-data-ui` skill: subscribe to the visible rows plus one screen above and below, change
subscriptions only when the visible rows leave that range, and throttle changes to about
150 ms (leading and trailing).

Feature 1's `useQuote(symbol)` does two things: it reads the symbol's quote from the store,
and it holds a subscription (`retain`) for as long as the component is mounted. If every price
cell used it as is, subscriptions would follow the *rendered* rows: each row entering or leaving
during a fast scroll would send a message right away, up to one per frame (60 a second), and no
throttle could sit in between.

## Options
- A. Cells subscribe themselves (`useQuote` as is). Rendering decides subscriptions.
- B. The list decides: one hook computes the window (visible rows ± one screen), keeps it while
  the visible rows stay inside, and applies changes through a 150 ms leading-and-trailing
  throttle. Cells read quotes without subscribing (`useQuote(symbol, { retain: false })`).
- C. Like A, but debounce subscription messages in `MarketSocket`.

## Decision
B.

## Trade-offs
| | A. Cells subscribe | B. List decides | C. Debounced socket |
|---|---|---|---|
| Messages while scrolling fast | Up to one per frame | At most one update per 150 ms | One at the end of the scroll |
| First view and the stop of a scroll | Immediate | Immediate (leading edge) and final state within 150 ms (trailing edge) | Delayed by the debounce |
| Prices of rows just scrolled in | Wait for their snapshot | Usually already subscribed (one screen ahead); otherwise the last known price, then the snapshot | Wait for the debounce, then the snapshot |
| Code | None | One hook (window, hysteresis, throttle) and a `retain: false` option | Timing logic inside the socket, for every consumer |
| Other consumers (detail page, watchlist) | Same mechanism | Keep `useQuote` with `retain` on, unchanged | Slowed down for no reason |

What we give up: subscriptions are no longer automatically tied to what is mounted. A cell
outside the window shows the last known price (or a dash) until the window catches up, at most
150 ms later. The hook needs its own tests (scenarios in `specs/stock-list`, "Subscriptions
follow the visible rows").

## When to revisit
If the list stops being virtualized, or if another screen needs the same pattern (then the hook
moves into the market layer).

## Evidence
To be measured with the `@perf` spec: subscription messages per second during the 5 s scroll
phase at 5,000 rows.
