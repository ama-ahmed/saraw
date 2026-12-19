# Proposal: no stream in a hidden tab, and a quote store that forgets

## Why

Two front-end weaknesses came out of the production review. A browser tab that is hidden
(another tab in front, the window minimized, the phone locked) keeps receiving, parsing and
validating up to 60 price messages a second that nobody sees: it costs the user battery and
data, and the server CPU and bandwidth. And the quote store keeps every stock it has ever
received, with its sparkline, until the page reloads: memory grows with every stock scrolled
past, and a stock nobody watches keeps an old price as if it were known.

The user also asked that the stream settings (stock count, updates per second, rows per tick)
not be treated as a performance issue: they are there so a reviewer can load the app, not
something an end user would turn up. This change does not touch them.

## What Changes

- **A hidden tab pauses the stream.** When the page becomes hidden, the app sends the existing
  `config` with `paused` true; when it is visible again it sends `paused` false and the prices
  catch up on the next batch. It uses the pause the contract already has: no new message, no
  server change.
- **The Pause button is not affected.** The hidden pause is kept apart from the user's: the
  button keeps reading "Pause" while the tab is hidden, and a stream the user paused stays
  paused when the tab comes back. A reconnect while hidden starts paused.
- **The quote store forgets quotes nobody watches.** A stock's quote is removed once, for 30
  seconds, nothing on the page has read it and the socket has not subscribed to it. A stock
  that comes back on screen is subscribed again and gets a fresh price from the `snapshot`,
  as a stock shown for the first time does today.
- **Not changed:** the server, the contract in `docs/api`, the stream settings, and the
  validation of every quote on the main thread.
- **README:** the two fixed points leave "Trade-offs at scale", and so does the main-thread
  validation point, since its cost only grows with the reviewer's stream settings.

## Capabilities

### New Capabilities
None.

### Modified Capabilities
- `live-quotes`: added "Hidden tab pauses the stream" and "Quotes nobody watches are
  forgotten"; "Reading a quote without subscribing" now says how long a stored quote stays
  readable without a subscription.

## Impact

- `apps/web` only: `market/marketSocket.ts` (a page-visibility input, the effective pause sent
  in `config`, and whether a symbol has consumers), `market/quoteStore.ts` (forgetting idle
  quotes), `market/market.tsx` (wiring the two), and their tests. Playwright tests for the
  hidden tab.
- No new package, no contract change, no server change. A decision note for the two choices.
