---
name: market-data-contract
description: How data crosses the wire in this repo. Use when adding or changing a REST endpoint, a socket message, or any code that sends, receives or validates one - in packages/contracts, apps/server or apps/web.
---

# Market data contract

`packages/contracts` is the single source of truth for everything that crosses the wire.
Both apps import from `@app/contracts`; neither defines a wire shape locally.

## Rules

1. **Schema first, then code.** Write the zod schema, export the inferred type
   (`export type Quote = z.infer<typeof Quote>`), then use it on both sides.
2. **Validate at the boundary, nowhere else.**
   - Server: parse every client message with its schema (`safeParse`). On failure, send the
     contract's `error` message and keep the connection.
   - Client: parse every server message in one `decode(raw)` function: `JSON.parse` in
     try/catch, then `ServerMessage.safeParse`. On failure drop the message, count it, log
     it in development. Bad data must never reach the store or React.
3. **Socket messages are a discriminated union on `type`.** Add a member to
   `ClientMessage` or `ServerMessage`; never overload an existing type with optional fields.
4. **Breaking change = bump `PROTOCOL_VERSION`** and say so in the OpenSpec change.
5. **Plain JSON types only.** Prices are numbers, times are epoch milliseconds, symbols are
   upper-case strings. No `Date`, no `undefined` (use `null` or omit with `.optional()`).

## Socket protocol baseline

Client to server:
- `subscribe { symbols }` / `unsubscribe { symbols }`: by symbol, never by row index.
- `config { tickRate }`: updates per second for this connection only.

Server to client:
- `snapshot { quotes }`: sent immediately after every subscribe, for the new symbols.
- `quotes { seq, quotes }`: batched changes at the connection's tick rate, latest value per
  symbol only (conflation).
- `heartbeat { ts }`: regular, so the client can detect a dead connection.
- `error { code, message }`.

Subscriptions are per connection and in memory. On reconnect the client sends them again.

## Adding or changing a message: checklist

1. Schema in `packages/contracts/src/` (one file per area: `quote.ts`, `socket.ts`, `rest.ts`).
2. Fixture in `packages/contracts/src/fixtures/` and a contract test that parses it.
3. Server handler typed from the contract; its test asserts the outgoing message parses.
4. Client `decode` and handler; its test feeds the fixture through `decode`.
5. The OpenSpec scenario that covers it.

## Anti-patterns

- `as Quote` casts on parsed JSON. Parse instead.
- A second copy of a type in `apps/web/src/types`.
- Index-based viewport messages (`startIndex`/`endIndex`): they break as soon as the list is
  sorted or filtered. Subscribe by symbol.
