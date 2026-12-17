---
name: market-data-contract
description: How the server and the web app agree on data without sharing code - the written contract in docs/api, each app's own types, validation at the boundary, example tests and compatibility rules. Use when adding or changing a REST endpoint or socket message, or any code that sends, receives or validates one, in docs/api, apps/server or apps/web.
---

# Market data contract

The server and the web app are deployed separately and share **no code**. What they share is
the written contract in `docs/api/`: the documents (`rest.md`, `socket.md`) and one JSON
example per request, response and message (`docs/api/examples/`). Read `docs/api/README.md`
before changing anything that crosses the wire.

## Who owns what

| Folder | Owner | Holds |
|---|---|---|
| `docs/api/` | contract-agent | The contract: documents and examples |
| `apps/server/src/protocol/` | backend-agent | The server's own zod schemas and types |
| `apps/web/src/market/protocol/` | frontend-agent | The web app's own zod schemas and types |

An app never imports from the other app or from a shared package. `pnpm boundaries` (part
of `pnpm check`) fails if one does. Test files may read files from `docs/api/examples/`.

## Rules

1. **Contract first, then code.** contract-agent changes the document and the examples;
   only then do the apps change their own types to match.
2. **Each app writes its own schemas from the document.** zod schema first, type inferred
   from it (`export type Quote = z.infer<typeof Quote>`).
3. **Validate what you receive, at the boundary, nowhere else.**
   - Server: parse every client message with its schema (`safeParse`). On failure, send the
     documented `error` message and keep the connection.
   - Web: parse every server message in one `decode(raw)` function: `JSON.parse` in
     try/catch, then `safeParse`. On failure drop the message, count it, log it in
     development. Bad data must never reach the store or React.
4. **Be a tolerant reader.** Never use `.strict()` on received data: unknown fields are
   ignored (zod objects drop them by default). A socket message with an unknown `type` is
   dropped and counted, not an error. This is what lets the two apps deploy at different times.
5. **Within a version, only add.** New optional fields, new message types, new endpoints.
   Renaming, removing or changing a field's type or meaning needs a new protocol version,
   and the server keeps supporting the previous one.
6. **Socket messages are a discriminated union on `type`.** Add a new type; never overload
   an existing one with optional fields that change its meaning.
7. **Plain JSON.** Prices are numbers, times are epoch milliseconds, symbols are upper-case
   strings. No `undefined`: omit optional fields, or use `null` where "no value" matters.

## Tests that keep both sides honest

The examples are the fixtures. Each app tests itself against them, never against the other
app's code, and in **both directions**: what it receives must parse, and what it really
sends must have the same fields and types as the example for it. A test that compares sent
messages only with objects written in the same app proves nothing about the contract.

- **Web:** every file in `docs/api/examples/socket/server/` goes through `decode` and comes
  out as the expected message; every REST example parses with the web app's schema.
  Also test that an unknown field and an unknown message type are tolerated. What the web
  app really sends (each socket message, each REST request body) has the same fields and
  types as its example in `docs/api/examples/socket/client/` or `docs/api/examples/rest/`.
- **Server:** each handler's real output has the same fields and types as its example (for
  fixed values like `GET /health`, the same value); every file in
  `docs/api/examples/socket/client/` passes the server's validation.
- **End-to-end:** the real server and web app together (test-engineer).

Read an example in a test with `readFileSync(new URL('../../../docs/api/examples/<file>',
import.meta.url))`, adjusting the `../` count to the test's folder.

## Adding or changing a message: checklist

1. OpenSpec change names the message or endpoint and says whether the change only adds.
2. contract-agent: document in `docs/api/`, example in `docs/api/examples/`. User approves.
3. Server: schema and type in `src/protocol/`, handler, example tests.
4. Web: schema and type in `src/market/protocol/`, `decode` and handler, example tests.
5. The OpenSpec scenario that covers it, and an end-to-end test where it matters.

## Anti-patterns

- Importing a type from the other app, or creating a shared package "to save typing".
- `as Quote` casts on parsed JSON. Parse instead.
- `.strict()` on data you receive.
- Changing what a field means while keeping its name.
- A field in the code that is missing from the document, or the reverse.
- Index-based viewport messages (`startIndex`/`endIndex`): they break as soon as the list
  is sorted or filtered. Subscribe by symbol.
