# API contract

This folder is the agreement between the server (`apps/server`) and the web app
(`apps/web`). It belongs to neither app. The two apps share no code and are deployed
separately, so this document and its examples are the only thing they share.

- [rest.md](rest.md): HTTP endpoints.
- [socket.md](socket.md): the price socket.
- [examples/](examples/): one real JSON example per request, response and message. Both
  apps' tests use these files, so they are part of the contract, not illustrations.

Protocol version: **1**.

## Who does what

| Who | Owns | Must |
|---|---|---|
| contract-agent | this folder | Change the document and the examples first, in an OpenSpec change the user approved |
| Server | `apps/server/src/protocol/` | Keep its own types; check what clients send; send exactly what is documented |
| Web app | `apps/web/src/market/protocol/` | Keep its own types; check what the server sends; never trust it blindly |

Neither app imports code from the other or from a shared package. A check in `pnpm check`
fails the build if one does.

## Keeping both sides in sync

There is no shared code, so the compiler cannot catch a mismatch. Three checks do instead:

1. **Example tests in each app, in both directions.** What an app receives must parse with
   its own schemas, and what it really sends (socket messages, REST request bodies and
   responses) must have the same fields and types as the example for it. The web app's tests
   feed every server example through its own decoder and every REST response example
   through its own schemas, and compare each socket message and REST request body it really
   sends with its example in `examples/socket/client/` or `examples/rest/`. The server's
   tests check that what it really sends has the same fields and types as the example, and
   that every client example passes its own validation. A test that compares sent messages
   only with objects written in the same app proves nothing about the contract.
2. **AI check.** In every review round, contract-agent compares both apps' types and tests
   with this document. A mismatch is a blocking finding.
3. **End-to-end tests** run the real server and the real web app together.

## Changing the contract

The two apps can be deployed at different times, so each must work with the previous
version of the other.

- **Within a version, only add.** New optional fields, new message types, new endpoints.
- **Never change a field in place.** Renaming, removing, or changing a field's type or
  meaning is a breaking change: it needs a new protocol version.
- **The server supports the current and the previous version.** The client says which
  version it speaks when it connects (see socket.md). A version the server does not
  support gets an `unsupported_version` error and the socket is closed.
- **Readers are tolerant.** Each app ignores fields it does not know. The web app drops
  socket messages of an unknown type (counted, logged in development) instead of failing.
  This lets the server be deployed first.
- **Deploy order for a change:** server first, then the web app. Remove support for an old
  version only after the web app no longer uses it.

Steps for a change: OpenSpec change, then contract-agent updates this folder (document plus
examples), the user approves, then each app updates its own types and tests.

## Running each app on its own

| App | Setting | Meaning | Default (local development) |
|---|---|---|---|
| Server | `PORT` | Port for REST and the socket | `8080` |
| Server | `HOST` | Address to listen on | `127.0.0.1` |
| Server | `STOCK_COUNT` | Number of stocks in the universe, integer from 1 to 5,000, read at start. Up to the default size it keeps the first real stocks; above it, adds generated stocks that are the same on every start. Any other value stops the server at start | unset: the default universe of about 150 real stocks |
| Server | `CORS_ORIGIN` | The web app's address the server accepts REST requests from | not used yet |
| Web app | `VITE_API_URL` | The server's address, used for the socket (see [socket.md](socket.md#connecting)) and REST | empty: same origin, through the dev proxy |

`VITE_API_URL` builds the socket address from the market data stream on. `CORS_ORIGIN` does
not exist in code yet: it arrives with the first REST call from the web app, which is the
first request a browser checks for CORS (WebSockets are not subject to CORS).

## Conventions

- JSON only. Prices are numbers, times are epoch milliseconds, symbols are upper-case
  strings. No `undefined`: omit an optional field, or send `null` when "no value" matters.
- Socket messages are objects with a `type` field. Each `type` has exactly one shape.
- Errors carry `"code": string` and `"message": string`, with codes listed in the document.
  Some codes add optional fields (for example `symbols` on the socket's `unknown_symbol`).

## Examples folder

```
examples/rest/<method>-<path>.json        e.g. get-health.json
examples/socket/client/<type>.json        what the web app sends
examples/socket/server/<type>.json        what the server sends
```
