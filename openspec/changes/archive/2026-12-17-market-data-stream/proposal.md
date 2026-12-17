# Proposal

## Why

Every later feature (stock list, detail page, watchlist) shows live prices, and none can be
built until prices exist and reach the browser. The earlier prototype got this wrong in ways
we documented (index-based windows, a second socket per page, stale prices persisted), so the
stream is built first, on its own, against the written contract in `docs/api/socket.md`
(decisions 0002, 0007, 0011).

## What Changes

- **Server (`apps/server`)**
  - A price simulator: a fixed universe of about 150 real-world tickers (symbol, name, sector,
    reference price) whose prices move in small random steps and never drop below $0.01.
  - A stress mode: `STOCK_COUNT` (up to 5,000) fills the universe with generated symbols that
    are the same on every start.
  - The price socket at one documented address, with the client's protocol version in the
    address: `subscribe` / `unsubscribe` by symbol, a per-connection `config { tickRate }`
    (1 to 60 per second), a `snapshot` on every subscribe, batched `quotes` with `seq` and only
    the latest value per symbol, `heartbeat`, and documented `error` codes. A version the
    server does not support gets `unsupported_version` and the socket is closed.
  - New message `hello`, sent first on every accepted connection: the protocol version, the
    default tick rate and the heartbeat interval. This only adds to the draft (version 1).
- **Web (`apps/web`)**
  - One `MarketSocket` for the tab, outside React: states `connecting`, `live`,
    `reconnecting`, `offline`; reconnect with backoff and jitter; dead-connection detection
    from heartbeats; every subscription and the tick rate resent after a reconnect.
  - `decode()` with the web app's own zod schemas in `src/market/protocol/`: bad or unknown
    messages are dropped and counted, never reach the store.
  - A quote store outside React that applies updates once per animation frame,
    reference-counted subscriptions, `useQuote(symbol)` and `useConnectionState()` through
    `useSyncExternalStore`.
  - The socket address: same origin through the Vite dev proxy (WebSocket upgrade enabled), or
    `VITE_API_URL` when the server is deployed elsewhere.
  - No visible UI: the stock list (feature 2) is the first screen that shows prices.
- **Contract (`docs/api`)**: `socket.md` goes from draft to final, with every field, limit,
  error code and the close code, plus one JSON example per message.
- **Tests**: example (contract) tests on both sides against `docs/api/examples/`, server tests
  over a real WebSocket connection, and web unit tests for reconnect, heartbeat timeout, bad
  messages, unknown message types, reference counting and frame batching.

Nothing breaks: protocol version 1 was a draft with no deployed client.

## Capabilities

### New Capabilities

- `market-simulation`: the stock universe (default and stress size) and how simulated prices
  move: step size, price floor, change against a reference price.
- `price-stream`: the server side of the price socket as seen on the wire: versioned connect,
  subscriptions by symbol, snapshots, batched quotes per connection tick rate, heartbeats,
  errors, slow clients, cleanup.
- `live-quotes`: how the web app receives and holds live prices: one shared connection with
  states and recovery, validation at the boundary, reference-counted subscriptions, per-frame
  updates that re-render only the symbols that changed.

### Modified Capabilities

None (no specs exist yet).

## Impact

- **Code**: new `apps/server/src/market/`, `apps/server/src/socket/`,
  `apps/server/src/protocol/`; new `apps/web/src/market/` (socket, protocol, store, hooks);
  `apps/web/vite.config.ts` (proxy `/ws` with WebSocket upgrade); `apps/web/src/main.tsx`
  (create the market once and provide it).
- **Contract**: `docs/api/socket.md` finalized; new `docs/api/examples/socket/client/*.json`
  and `docs/api/examples/socket/server/*.json`; `STOCK_COUNT` added to the settings table in
  `docs/api/README.md`.
- **Packages** (listed in design.md, installed only after approval): a WebSocket plugin for
  Fastify on the server (plus the `ws` types it needs, dev only); a DOM implementation for one
  web test file (dev only).
- **Decisions**: a note for the socket details chosen here (hello message, version rejection,
  latest-value batching and slow clients).
- **Not touched**: REST endpoints (the stock list endpoint arrives with feature 2), any UI.
