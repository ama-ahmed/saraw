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

Revisited 2026-12-18 (0020, change `live-controls`): kept at 20,000 stocks. The list still owns
its subscriptions and subscribes only the visible rows plus one screen above and below; no
control subscribes the whole list, unlike tablecn's rapid demo, which updates every row held in
memory. Rows per tick thins the batches on the server side; it does not change what the list
subscribes.

Revisited 2026-12-18 (0022, change `markets-dashboard`): on desktop the table now scrolls in its
own box, so "the visible rows" and "one screen" are the table box's rows and height, read from
the element virtualizer, not the viewport's; on a phone they stay the viewport's. The rule is
unchanged; the Evidence below was measured with page scroll.

## Evidence
- First view at 1280 x 800: 10 rows on screen, one `subscribe` with rows 0 to 19
  (`e2e/stock-list.spec.ts`, exact check). The first build subscribed 0 to 27, because it
  counted rows under the header and decided before the list's offset was measured; both fixed.
- Fast scrolling over a 5,000-row list: subscription changes at least 125 ms apart, timed
  inside the page when each message is sent; after the stop, every visible row is subscribed
  and the window holds at most three screens of rows. Passed 30 runs in a row (2026-12-17).
