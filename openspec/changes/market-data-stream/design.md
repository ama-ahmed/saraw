# Design

## Context

- The server is a bare Fastify 5 app with `GET /health` (`apps/server/src/app.ts`); the web
  app is a placeholder page (`apps/web/src/App.tsx`). Neither has any market code yet.
- `docs/api/socket.md` is a draft of the message table (decision 0002). This change makes it
  final. The apps share no code (0011): each writes its own zod schemas from the document and
  tests itself against `docs/api/examples/`.
- Fixed by earlier decisions: subscribe by symbol over one socket per tab (0002), parse and
  validate on the main thread in one `decode()` (0007), live prices never in React Query (0008),
  quality targets of 0009 (the list feature measures them; this change must not stand in
  their way).
- Node 22 has a global `WebSocket` client, so server tests can open real connections without a
  package. Vitest runs both apps as projects in a Node environment.

## Goals / Non-Goals

**Goals:**
- A server that can feed 5,000 simulated symbols at up to 60 batches per second per connection
  without per-connection work growing with the universe size.
- A web client whose cost per tick is proportional to the symbols that changed, not to the
  number of consumers or rows.
- Every piece testable without a browser or a running server (injected clock, random source,
  WebSocket constructor, frame scheduler).

**Non-Goals:**
- Any visible UI (the stock list is feature 2), REST endpoints (the stock list endpoint is
  feature 2), price history (feature 3 builds on the simulator).
- Authentication, rate limiting of client messages, several server instances (0002 says when
  to revisit).
- Checking the `Origin` header or `CORS_ORIGIN`: browsers do not apply CORS to WebSockets and
  the data is public. `CORS_ORIGIN` arrives with the first REST call from the web app.
- Playwright and end-to-end tests: they arrive with the first UI feature. The dev proxy is
  checked by hand in this change.

## Messages (protocol version 1, additions only)

The draft in `docs/api/socket.md` is kept as is and completed; nothing was deployed, and every
item below only adds. contract-agent finalizes names, limits and examples.

| Direction | `type` | Fields |
|---|---|---|
| client → server | `subscribe` | `symbols: string[]` |
| client → server | `unsubscribe` | `symbols: string[]` |
| client → server | `config` | `tickRate: integer 1..60` |
| server → client | `hello` (**new**) | `version`, `tickRate` (default), `heartbeatMs` |
| server → client | `snapshot` | `quotes: Quote[]` |
| server → client | `quotes` | `seq: integer ≥ 1`, `quotes: Quote[]` (never empty) |
| server → client | `heartbeat` | `ts` |
| server → client | `error` | `code`, `message`, optional `symbols` (for `unknown_symbol`) |

`Quote`: `symbol`, `price`, `change`, `changePercent` (1.5 means +1.5 %), `ts` (epoch ms of the
price change).

Values confirmed by contract-agent and documented in `docs/api/socket.md` (the document is
the reference if anything here disagrees): address `/ws?v=1`; default tick rate 10; heartbeat
every 5,000 ms; 1 to 1,000 symbols per `subscribe` or `unsubscribe` and at most 1,000 per
connection; symbols match `^[A-Z][A-Z0-9.]{0,9}$`; error codes `unsupported_version`,
`invalid_json`, `invalid_message`, `unknown_type`, `unknown_symbol`, `too_many_symbols`; close
code 4000 after `unsupported_version`; client messages up to 64 KB; slow-client threshold
1 MiB (1,048,576 bytes) of unsent data.

Details the contract adds so both sides behave the same way:
- A message with an empty `symbols`, more than 1,000 symbols or a symbol that does not match
  the format is `invalid_message` (a shape error); `too_many_symbols` is only the
  per-connection limit, and that `subscribe` gets no snapshot.
- `unknown_symbol` comes right after the `snapshot` of the same `subscribe`; if every symbol is
  unknown, the snapshot is empty.
- A binary frame is `invalid_message`. A client message above 64 KB closes the connection
  with the standard code 1009 instead of an `error` (the WebSocket library's `maxPayload`), so
  the server never buffers an oversized message.
- Only `quotes` batches are skipped for slow clients; a skipped batch uses no `seq`.
- The server's WebSocket ping uses the same interval as the heartbeat (`heartbeatMs`).
- `change` has at most two decimals and `changePercent` is rounded to two decimals; readers
  check types, not decimals.

No REST endpoint is added or changed.

## Decisions

### 1. Fastify WebSocket plugin on the same server
Use `@fastify/websocket` (the official plugin, built on `ws`) and register `GET /ws` on the
existing app.
- *Raw `ws` on Fastify's `upgrade` event*: one package less, but we would route upgrades and
  manage shutdown ourselves, and lose `injectWS` for tests.
- *Socket.IO*: its own protocol on top of WebSocket and a ~15 KB client; we would have to
  document its framing in the contract and could not use the browser's plain `WebSocket`.

### 2. A `hello` message, and rejecting a version after the handshake
The server accepts the upgrade, checks `v`, and either sends `hello` or sends
`error { code: 'unsupported_version' }` and closes with a documented application close code.
- *Reject the HTTP upgrade with a 4xx*: browsers hide the status of a failed handshake (the
  client only sees close code 1006), so it could not tell "wrong version" from "server down"
  and would retry forever.
- *No `hello`, constants in both apps*: the heartbeat interval would be written twice; if the
  server changed it, an older web app would time out a healthy connection. `hello` lets the
  two apps deploy separately (0011) and tells the client the server accepted its version, so
  `live` means "accepted", not just "TCP open".

### 3. A fixed-rate simulator, and per-connection batching by "changed since last sent"
The simulator steps all prices on one timer (about 60 steps per second; each step moves a
random share of the symbols by a small relative amount, floored at $0.01; a slight pull toward
the reference price keeps long runs believable). Fix round: the random push per move is about
±0.05 % and one step is capped at 0.1 %, so a price stays within a few percent over a minute;
the pull must stay well below the push, or prices stick to the reference price. Each symbol carries a version number that
goes up when its sent (cent-rounded) price changes. Each connection has its own flush timer at
its tick rate; on each flush it walks its own subscriptions and sends the symbols whose
version is newer than the one it last sent.
- *Simulator pushes change events to subscribed connections*: needs a symbol-to-connections
  index and allocates per event; at 5,000 symbols × 60 steps that is 300,000 events a second.
- With "changed since last sent", a connection's cost per flush is proportional to its own
  subscriptions (a few hundred at most), latest-value-only falls out for free, and so does the
  slow-client rule below.
- The simulator always runs, with or without clients: prices keep moving like a real market,
  and the cost (at 5,000 symbols, well under a millisecond per step; measured during build) is
  fixed.

### 4. Slow clients: skip, do not queue
Before a flush the connection checks the socket's buffered amount; above a threshold (1 MiB,
documented in `docs/api/socket.md`) it skips the flush. Because a flush always sends the latest
value of everything changed since the last send, skipped flushes lose nothing but intermediate
prices.
- *Queue everything*: memory grows without bound for a stalled client, and when it recovers it
  replays stale prices.

### 5. Stock universe in code; `STOCK_COUNT` to grow it
About 150 real tickers (symbol, name, sector, reference price) live in a data module in the
server. `STOCK_COUNT` (1 to 5,000, read at start) truncates or extends it with generated
stocks from a seeded generator, so the list is identical on every start (the stock list
feature will cache it for 24 h, 0008).
- *A runtime switch* (REST or socket): the universe is global and the stock list will be
  cached by clients, so changing it while running would leave clients with a wrong list.
- *A file or database*: nothing to persist; the data never changes at runtime.

### 6. Web: one `MarketSocket` and one quote store, created outside React
`src/market/` holds:
- `protocol/`: the web app's own zod schemas, inferred types, `PROTOCOL_VERSION`, and
  `decode(raw)` with counters (invalid, unknown type, invalid quotes, seq gaps).
- `MarketSocket`: the connection state machine. Dependencies are injected (WebSocket
  constructor, timers, clock, random, online status), so unit tests drive it with a fake
  socket and fake timers.
- `QuoteStore`: committed `Map<symbol, Quote>` and listeners per symbol; incoming quotes go
  into a pending latest-value map, flushed once per animation frame (scheduler injected).
- `MarketProvider`, `useQuote(symbol)`, `useConnectionState()`, `useMarket()` for the tick rate.
  `main.tsx` creates the market once and connects it.

### 7. Reconnect and liveness rules
- Delay for attempt *n*: base = min(0.5 s × 2ⁿ, 15 s), actual = random in [base / 2, base]
  ("equal jitter"), so many tabs do not reconnect in step after a server restart. Reset when
  `hello` arrives.
- A connection attempt that has not reached `hello` within 10 s counts as failed.
- Liveness: a watchdog checks *time since the last message* against 2.5 × `heartbeatMs`
  instead of relying on a timer that is reset per message. Background tabs throttle timers; a
  late timer then still sees a recent message and does not kill a healthy connection.
- `navigator.onLine` false → `offline`, no attempts; `online` → attempt at once with a reset
  delay. `unsupported_version` → `offline` for good (the page needs a newer build).

### 8. Subscriptions: reference counts, coalesced per task
`retain(symbol)` and `release(symbol)` change counts at once but only mark the symbol dirty; a
microtask then sends at most one `unsubscribe` and then one `subscribe` for the net changes.
The client keeps at most 1,000 symbols subscribed (the per-connection limit); symbols beyond
that wait in order and take places as they are freed, so no message is ever split and the
server never answers `too_many_symbols`. Symbols not matching the documented format are
refused before they are counted. React StrictMode's mount, unmount, mount and a virtual
list mounting 100 rows therefore cost at most one message each way. `useQuote` does both
`store.subscribe(symbol)` and `socket.retain(symbol)` inside the `useSyncExternalStore`
subscribe function, so React's own lifecycle keeps the counts balanced.

### 9. Per-quote validation inside a batch
`decode` checks the envelope with zod, then each quote on its own; a bad quote is dropped and
counted, the rest of the batch is applied.
- *Drop the whole batch*: the server sends a symbol again only when it changes, so one bad
  quote would leave up to a thousand prices stale for an unknown time.
- Cost: one small `safeParse` per quote; at a few hundred quotes per batch and 60 batches per
  second this is the first thing to profile in the list feature (0007 says when to move it to
  a worker).

### 10. Tests without a browser
- Server: example tests against `docs/api/examples/`, plus tests over a real connection
  (`app.listen({ port: 0 })` and Node's global `WebSocket`) with a seeded random source and
  short intervals; simulator tests with fake timers.
- Web: plain Vitest in Node for `decode`, `MarketSocket` and `QuoteStore`; one hook test file
  uses `// @vitest-environment happy-dom` to render with React's own `act` and `createRoot`.

## Packages

| Workspace | Package | Version | Kind | Why |
|---|---|---|---|---|
| `apps/server` | `@fastify/websocket` | `^11.3.8` | dependency | Official Fastify WebSocket plugin: the `/ws` route on the existing server, ping/pong, `maxPayload`, `injectWS` for tests |
| `apps/server` | `@types/ws` | `^8.18.2` | devDependency | Types for `ws`: the plugin's own type definitions import `ws`, but `@types/ws` is only a devDependency of the plugin, and its README asks TypeScript users to install it |
| `apps/web` | `happy-dom` | `^21.0.4` | devDependency | DOM for the one test file that renders `useQuote` and `useConnectionState`; the rest of the tests stay in Node |

Checked with `pnpm view` on 2026-12-17 (latest versions):
- `@fastify/websocket` 11.3.8: registers itself for `fastify: '5.x'` (repo: `^5.12.10`); no
  peer dependencies, no `engines`; depends on `ws ^8.16.0`, `duplexify`, `fastify-plugin ^6`.
- `@types/ws` 8.18.2: no peer dependencies; matches `ws` 8.x.
- `happy-dom` 21.0.4: `engines.node >=20` (repo: `>=22.20`); no peer dependencies; Vitest
  5.1.2 lists `happy-dom: '*'` as an optional peer, so any version works.
- `ws` itself is not added: it comes with the plugin, and the server only needs its types.

No other package: the browser's `WebSocket`, React's `useSyncExternalStore` and `act`, Node
22's global `WebSocket` for server tests, and the existing zod cover everything.

Fix round (tasks 1.4, 2.9, 2.10, 3.6 to 3.8): no new package, in either app. Node types for
the web app's test files come from the `@types/node` already in the root `package.json`.

## Risks / Trade-offs

- [Both builders run `pnpm check` on one branch at the same time; one side's unfinished code
  can fail the other's typecheck] → each side touches only its own app; the evaluate loop's
  first round runs checks on the combined result.
- [Timer-based server tests can be flaky on a loaded machine] → seeded random source, injected
  intervals, assertions with margins ("at most rate + 1"), fake timers where possible.
- [Prices rounded to cents can hide small steps, so a cheap stock may not change for a while]
  → acceptable for a simulation; the version number follows the sent price, so no empty
  updates are sent.
- [The dev proxy for `/ws` is only checked by hand in this change] → the orchestrator checks
  it after the build; feature 2's end-to-end tests cover it from then on.
- [The existing Vite proxy forwards `/api` to the server without removing the prefix, while
  `GET /health` has none] → left as is; feature 2 settles REST paths.
- [zod in the client bundle] → already a dependency; the bundle budget (0009) is measured with
  the list feature.

## Migration Plan

None: nothing is deployed. Deploy order for later changes stays "server first, then web app".

## Open Questions

- Whether `decode` needs a worker at 60 ticks/s: measured in the stock list feature (0007).
- How price history (feature 3) is generated so that the 1D chart ends at the live price: the
  simulator's public interface may grow then, the protocol does not change.
