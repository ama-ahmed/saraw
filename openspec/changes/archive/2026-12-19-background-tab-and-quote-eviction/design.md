# Design

## Context

- `MarketSocket` (`apps/web/src/market/marketSocket.ts`) holds the user's pause (`paused`) and
  sends it in every `config`; `onHello` resends the settings on a new connection. Pause on the
  server stops `quotes`, `breadth`, `rank` and `summary` but keeps heartbeats, and the first
  batch after a resume carries the latest value of every changed symbol (`docs/api/socket.md`,
  "Pause"). So a hidden tab can use the existing message.
- `QuoteStore` (`market/quoteStore.ts`) keeps `committed` (symbol → latest quote, with the
  32-point spark) and per-symbol `listeners`. It never deletes from `committed`.
- Readers and subscribers are different. List cells read with `useQuote(symbol, { retain:
  false })` (a store listener only), while the list's subscription window calls
  `socket.retain` for the rows near the screen without reading them. The `spark` comes only in
  a `snapshot`, so a quote the socket still subscribes to must not be dropped: later `quotes`
  would never bring the sparkline back.

## Goals / Non-Goals

**Goals:**
- No `quotes` while the page is hidden, with no visible change when it comes back.
- The store holds only what is read or subscribed, plus a short grace period.

**Non-Goals:**
- Closing the socket while hidden (see Decisions).
- Pausing when the window is visible but not focused (a second window next to it still shows
  the prices).
- Moving validation off the main thread, or changing the stream settings.

## Decisions

1. **Pause, not disconnect, while hidden.** The hidden flag joins the user's pause: `config`
   carries `paused: userPaused || hidden`. `getPaused()` keeps returning the user's pause, so
   the button and "Leaving Markets resumes" are untouched. The socket takes a page-visibility
   input like its network input (`isHidden()` and `subscribe(listener)`, the browser one built
   on `document.visibilityState` and `visibilitychange`), so tests can drive it.
   - *Alternative, close the socket after a while hidden:* frees the server's per-connection
     state too, but every return costs a reconnect, a resubscribe of up to 1,000 symbols and a
     visible "Connecting" state. Pause gives back almost all the bandwidth and CPU (the server
     skips the batch build while paused) at no visible cost. A long-hidden close can be added
     later.
   - *Alternative, a delay before pausing:* saves two small `config` messages on a quick tab
     switch, not worth a timer.
2. **Forget a quote only when it is neither read nor subscribed, after 30 seconds.** The store
   asks the socket whether a symbol still has consumers (`hasConsumers(symbol)`, counting the
   ones waiting for a place too). When a symbol's last listener leaves, or a quote is
   committed for a symbol with no listener, the store notes the time; a single timer, armed
   only while some symbol is idle, removes those idle for 30 seconds that still have no
   listener and no consumer. A listener coming back clears the note.
   - *Alternative, a size cap (keep the latest N):* simpler, but a cap below what is on screen
     drops live rows, and one above it does nothing for the stale-price problem.
   - *Alternative, forget at once on the last listener:* the list remounts cells while
     scrolling and the stock page mounts after the list unmounts; the grace period keeps those
     instant.
   - The 30 seconds is a constructor option, so unit tests use a fake clock.
3. **No contract or server change**, so no contract gate: the change only sends `config`
   messages the contract already allows. Protocol version 1 unchanged; no message or endpoint
   added.

## Packages

None.

## Risks / Trade-offs

- [A hidden tab's prices are old when it comes back] → the first batch after resume carries
  every changed symbol; at rows per tick 100 % that is one batch.
- [Browsers throttle timers in hidden tabs, so the eviction timer may run late] → late only
  means memory is freed later; nothing reads a forgotten quote.
- [An offline row scrolled back after 30 seconds shows `—` instead of an old price] → on
  purpose: the price was not live, and it fills from the `snapshot` once online.
- [Playwright cannot hide a page for real in headless Chromium] → the e2e tests switch the
  page's visibility with a small script (`document.visibilityState` and a `visibilitychange`
  event); the unit tests drive the visibility input directly.
