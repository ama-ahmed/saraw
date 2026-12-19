# Tasks

## 1. Contract

- [x] 1.1 None: the change only sends the existing `config` `paused` field. Check that
  `docs/api/socket.md` "Pause" needs no edit (heartbeats while paused, catch-up after resume).
- [x] 1.2 Decision note 0025 in `docs/decisions/`: pause (not disconnect) while hidden, and
  forget a quote only when neither read nor subscribed, after 30 seconds, against a size cap.

## 2. Backend

- [x] 2.1 None: no server change. `pnpm check` still passes for `apps/server`.

## 3. Frontend

- [x] 3.1 `market/marketSocket.ts`: a page-visibility input (browser one on
  `document.visibilityState` and `visibilitychange`); `config` sends `paused` as the user's
  pause or hidden; a visibility change sends a `config` only when the effective pause changes;
  `onHello` resends when the effective pause is on; `getPaused()` stays the user's pause;
  `hasConsumers(symbol)`. Unit tests in `market/marketSocket.test.ts` for every "Hidden tab
  pauses the stream" scenario at socket level.
- [x] 3.2 `market/quoteStore.ts`: idle time per symbol (no listener), one timer armed only while
  something is idle, removal after 30 seconds when there is still no listener and the socket
  reports no consumer; grace and clock injectable. Unit tests in `market/quoteStore.test.ts` for
  forget, keep while read, keep while subscribed, listener back in time, quote committed with no
  listener, and `dispose` clearing the timer.
- [x] 3.3 `market/market.tsx`: wire the store to `socket.hasConsumers`. Tests in
  `market/liveQuotes.test.tsx`: a forgotten symbol shown again subscribes and shows the
  snapshot's price and spark; a reader alone within 30 seconds (the changed "Reader alone"
  scenario).

## 4. Tests

- [x] 4.1 e2e in `e2e/market-controls.spec.ts`: hiding the page sends `paused` true and stops
  `quotes`; showing it sends `paused` false and a price moves while the button reads "Pause";
  the user's pause outlasts a hidden tab; the stock page in a hidden tab.
- [x] 4.2 Run the changed "Reader alone" tests and the new e2e tests 10 times in a row each, as
  CLAUDE.md asks for a changed scenario, and log the counts in `docs/ai-workflow.md`.
- [x] 4.3 Full `pnpm check`, `pnpm e2e`, `pnpm e2e:perf`, `pnpm e2e:smoke`; first JavaScript
  still at most 200 KB gzipped.

## Workflow follow-up

- README "Trade-offs at scale": remove the hidden-tab, quote-store and main-thread validation
  points; update the size in "Quality numbers" if it moved.
- Session log in `docs/ai-workflow.md`, archive, merge into `main`.
