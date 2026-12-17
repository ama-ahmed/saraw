# Tasks

Owners: **Contract** = contract-agent (edits `docs/api/` only), **Backend** = backend-agent
(`apps/server/` only), **Frontend** = frontend-agent (`apps/web/` only), **Tests** =
test-engineer (test files only). Each Backend and Frontend task lands its own tests.

## 1. Contract

- [ ] 1.1 Finalize `docs/api/socket.md` for protocol version 1: the connect address and version parameter, every client and server message (including the new `hello`) with each field's type and meaning, the `Quote` shape, ordering guarantees (`hello` first, a `snapshot` before any `quotes` containing its symbols), default tick rate, heartbeat interval, limits (symbols per message and per connection, symbol format, message size), slow-client behavior, every error code, and the close code after `unsupported_version`. Verify: every message in the tables has a field table and an example link, and nothing in the document says "draft".
- [ ] 1.2 Add one example per message: `docs/api/examples/socket/client/{subscribe,unsubscribe,config}.json` and `docs/api/examples/socket/server/{hello,snapshot,quotes,heartbeat,error}.json` (the `error` example shows `unknown_symbol` with its `symbols` field). Verify: every file parses as JSON and uses only documented fields with real symbols from the default universe.
- [ ] 1.3 Add `STOCK_COUNT` (server, 1 to 5,000, default: the real universe) to the settings table in `docs/api/README.md` and mark the socket address as implemented. Verify: the table lists it with its default.

## 2. Backend

- [ ] 2.1 Write the server's own protocol module in `apps/server/src/protocol/`: zod schemas for client messages (tolerant, no `.strict()`), types for server messages, the protocol version, limits and error codes from `docs/api/socket.md`. Verify: a test sends every file in `docs/api/examples/socket/client/` through the schemas and all pass.
- [ ] 2.2 Add the stock universe in `apps/server/src/market/`: about 150 real tickers (symbol, name, sector, reference price) and a seeded generator that fills up to `STOCK_COUNT` (1 to 5,000) with stable, non-colliding symbols; an invalid count stops the server with a message naming the range. Verify: tests for every scenario of the "Realistic default universe" and "Stress universe" requirements.
- [ ] 2.3 Add the price simulator: fixed-rate steps that move a random share of symbols by a small relative amount, floor at $0.01, cent-rounded prices for sending, change and change percent against the reference price, a version per symbol that rises when the sent price changes, injectable random source and clock, started and stopped with the Fastify app (`onClose`). Verify: tests for the step bound, the floor, the change values and "prices move without clients"; a note in the result with the measured step time at 5,000 symbols.
- [ ] 2.4 Register `@fastify/websocket` and the socket route at the documented address: check the version, then send `hello` or send `unsupported_version` and close with the documented close code. Verify: tests over a real connection (`listen({ port: 0 })` and Node's global `WebSocket`) for the "Versioned connect" scenarios.
- [ ] 2.5 Handle client messages per connection: `subscribe` (snapshot, `unknown_symbol`, `too_many_symbols`, re-subscribe), `unsubscribe` (ignore unknown), `config` (1 to 60, integers only), and the errors `invalid_json`, `invalid_message`, `unknown_type`, keeping the connection open and ignoring unknown fields. Verify: tests for every scenario of "Subscribe by symbol with a snapshot", "Unsubscribe by symbol", "Per-connection tick rate" and "Bad client messages get an error and keep the connection".
- [ ] 2.6 Add per-connection batching and liveness: a flush timer at the connection's tick rate sending only symbols changed since last sent (latest value, each once, no empty batches), `seq` from 1, skipping flushes while the socket's buffered amount is above the documented threshold, heartbeats at the announced interval, ping/pong to close silent clients, and releasing all state and timers on close. Verify: tests for every scenario of "Batched quotes with only the latest value", "Sequence numbers", "Heartbeat", "Slow clients do not build a backlog" and "Connection state is released".
- [ ] 2.7 Add the server example tests: the real `hello`, `snapshot`, `quotes`, `heartbeat` and `error` output has the same fields and types as each example in `docs/api/examples/socket/server/`. Verify: the tests pass and fail if a field is renamed.
- [ ] 2.8 Read `STOCK_COUNT` in `apps/server/src/index.ts`, log the universe size on start, and close the app on `SIGINT`/`SIGTERM`. Verify: `STOCK_COUNT=5000 pnpm --filter @app/server start` logs 5,000 stocks and stops cleanly on Ctrl+C (run it with a timeout, never leave it running).

## 3. Frontend

- [ ] 3.1 Write the web app's own protocol module in `apps/web/src/market/protocol/`: zod schemas and inferred types for every server message, `PROTOCOL_VERSION`, and `decode(raw)` that drops and counts invalid JSON, invalid messages, unknown types and single invalid quotes inside a batch, logging only in development. Verify: tests for every scenario of "Validation at the boundary", including every file in `docs/api/examples/socket/server/`.
- [ ] 3.2 Build the socket address from `VITE_API_URL` or the page origin with the documented path and version, type `VITE_API_URL` for Vite, and proxy the socket path to `http://127.0.0.1:8080` with `ws: true` in `apps/web/vite.config.ts`. Verify: tests for both "Socket address" scenarios.
- [ ] 3.3 Add the quote store: a pending latest-value map flushed once per animation frame through an injected scheduler, listeners per symbol, older quotes ignored, last quotes kept on disconnect. Verify: tests for every scenario of "Updates once per frame, only for what changed" and "Last prices are kept on disconnect".
- [ ] 3.4 Add `MarketSocket` outside React: states `connecting`/`live`/`reconnecting`/`offline`, `hello` → `live`, backoff with equal jitter (0.5 s doubling to 15 s, reset on `live`), a 10 s connect timeout, a watchdog on time since the last message (2.5 × `heartbeatMs`), browser offline/online, `unsupported_version` as final, reference-counted `retain`/`release` coalesced per microtask and chunked to the documented maximum, `setTickRate` (1 to 60), and resending config and subscriptions after every reconnect; all dependencies injectable. Verify: tests with a fake WebSocket and fake timers for every scenario of "One shared connection with a visible state", "Reconnect with backoff and jitter", "Dead connection detection", "Resubscribe after reconnect", "Offline", "Reference-counted subscriptions" and "Tick rate setting".
- [ ] 3.5 Add the React layer: `MarketProvider`, `useQuote(symbol)` and `useConnectionState()` with `useSyncExternalStore`, `useMarket()` for the tick rate; `main.tsx` creates the market once and connects it. No visible UI. Verify: a test file with `// @vitest-environment happy-dom` shows 50 consumers share one socket, a batch with only `MSFT` does not re-render an `AAPL` consumer, and a state change re-renders only state readers.

## 4. Tests

- [ ] 4.1 Map every scenario in `specs/market-simulation`, `specs/price-stream` and `specs/live-quotes` to at least one test, and add the missing ones in the owning app's test files. Verify: the scenario-to-test list in the result has no gaps and `pnpm test` passes.
- [ ] 4.2 Check the example tests on both sides fail when an example and the code disagree (rename a field in a scratch copy, not in `docs/api`). Verify: both sides' example tests catch it; the result says how it was checked.

## Workflow follow-up

- Orchestrator: run `pnpm dev`, open a WebSocket to `ws://localhost:5173/ws?v=1` through the dev proxy, subscribe to a few symbols and see `hello`, `snapshot`, `quotes` and `heartbeat` arrive; stop the dev servers.
- Orchestrator: write the decision note for the socket details (hello, version rejection, latest-value batching and slow clients).
- After user approval: archive the change, add the run to `docs/ai-workflow.md`, commit on the feature branch.
