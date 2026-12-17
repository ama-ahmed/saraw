---
name: live-data-ui
description: Rules for showing live prices in apps/web without wasting renders - the shared socket client, the quote store, per-symbol subscriptions, flashes, formatting and connection states. Use for any component or hook that renders prices or talks to the price socket.
---

# Live data in the UI

Prices can change up to 60 times a second for thousands of rows. The design goal: a tick
re-renders only the cells whose price changed, never the list.

## Architecture

- **One socket for the whole app** (`MarketSocket`), created once outside React and provided
  through context. Components never call `new WebSocket`.
  - States: `connecting`, `live`, `reconnecting`, `offline`.
  - Reconnect with exponential backoff and jitter (0.5 s, 1 s, 2 s ... max ~15 s).
  - Treat ~2 missed heartbeats as a dead connection and reconnect.
  - On reconnect, resend every active subscription.
  - All incoming data goes through one `decode()` function (see the `market-data-contract`
    skill), using the web app's own schemas in `src/market/protocol/`.
- **Quote store** outside React: `Map<symbol, Quote>` plus listeners per symbol.
  - Buffer incoming quotes and notify listeners once per animation frame.
  - `useQuote(symbol)` reads it with `useSyncExternalStore`, subscribing to that symbol only.
- **Reference-counted subscriptions.** `useQuote` adds a reference; the socket sends
  `subscribe` only on 0 to 1 and `unsubscribe` only on 1 to 0. The list, the detail page and
  the watchlist can watch the same symbol independently.

## Rendering rules

- The list's data is the stable array of symbols. Each price cell calls `useQuote` itself.
  The parent never holds prices in state.
- Rows are memoized and keyed by symbol, never by index.
- **React Query is for request/response data only** (stock list metadata, chart history).
  Never put live quotes in it, and never persist them.
- Number formatting: create `Intl.NumberFormat` instances once at module level. Use
  `font-variant-numeric: tabular-nums` so digits do not jump.
- Up/down is shown with a sign and an icon as well as color.
- Price flash: animate the cell element with the Web Animations API from a ref, not with
  React state. Skip it when `prefers-reduced-motion` is set, when the connection is not
  live, and during fast scrolling.

## Virtualized list subscriptions

- Subscribe to the visible rows plus one screen above and below.
- Throttle subscription changes (~150 ms, leading and trailing) and only send when the
  visible range leaves the subscribed range.
- Rows entering the view render the last-known quote immediately; the server's `snapshot`
  makes them live right after.

## Failure handling

- Formatters render an em dash for missing or non-finite numbers.
- Each area (list, detail, chart) has its own error boundary with a retry button.
- Never blank the screen on disconnect: keep the last prices, show the connection state,
  pause flashes.

## How to check yourself

- React Profiler: a tick should commit only price cells.
- Performance overlay (FPS, messages/s, rows updated/s) at 5,000 rows and 60 ticks/s.
