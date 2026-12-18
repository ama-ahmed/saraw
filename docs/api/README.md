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
   responses) must have the same fields and types as the example for it.
   - **Web app:** its tests feed every server example (`examples/socket/server/`) through its
     own decoder, and check every REST response example for the endpoints it calls with its
     own schemas: today `get-api-stocks.json` for `GET /api/stocks` (with or without `count`) and
     `get-api-stocks-symbol-history.json` for `GET /api/stocks/{symbol}/history`. It does not
     call `GET /health`, so it does not check `get-health.json`. It does not read REST error
     bodies: it goes by the HTTP status alone (a `404` from the history means the stock does
     not exist; any other status outside 2xx is a failed request), so it does not check
     `error-*.json` either. It compares each socket message and REST request body it really
     sends with its example in `examples/socket/client/` or `examples/rest/`. When the web app
     starts calling an endpoint, the same change adds that endpoint's response examples to
     its tests.
   - **Server:** its tests check that what it really sends (each socket message, each
     endpoint's response, each REST error body) has the same fields and types as the example
     for it, and that every client example passes its own validation. For REST errors that
     means every `examples/rest/error-*.json` file: a test makes the server send that code
     (for `internal_error`, by making the handler fail) and compares the body with the
     example, with no field missing and none added.
   - **Types come from the document, not from the example's literal.** A field documented as
     `integer` must be a whole number. A field documented as `number` may hold any number,
     including a whole one: a price of `412` matches the example's `412.1`.

   A test that compares sent messages only with objects written in the same app proves
   nothing about the contract.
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
| Server | `PORT` | Port for REST and the socket. A whole number from 0 to 65535 written as plain digits; 0 picks a free port. Any other value (`abc`, `-1`, `65536`, `80.5`, empty) stops the server at start | `8080` |
| Server | `HOST` | Address to listen on. Any non-empty address, for example `0.0.0.0` in a container. Empty or only spaces stops the server at start | `127.0.0.1` |
| Server | `STOCK_COUNT` | Size of the default stock list: the answer to `GET /api/stocks` without `count` holds the first `STOCK_COUNT` stocks of the universe (see [rest.md](rest.md#which-stocks)). Integer from 1 to 20,000 written as plain digits, read at start. Up to 151 it keeps the first real stocks; above that, it adds generated stocks that are the same on every start. The universe itself always holds 20,000 stocks, whatever this setting says, and the price socket accepts all of them. Any other value stops the server at start, with a message naming the range 1 to 20,000 | unset: 151, the real stocks |
| Server | `CORS_ORIGIN` | The web app's origin, when the web app is served from another origin than the server. REST responses under `/api` then allow that origin (see [rest.md](rest.md#cross-origin-requests)). Format: one origin, `http` or `https` with a host and an optional port, for example `https://app.example.com` or `http://localhost:5173`; a single trailing `/` is accepted. The server compares the request's `Origin` header with it as browsers write origins (lower-case, without the default port). Any other value (a path, a list, `*`, `not a url`) stops the server at start with a message saying `CORS_ORIGIN` must be an origin such as `https://app.example.com` | unset: no CORS headers, so the web app must be served from the same origin as the server or through the dev proxy |
| Web app | `VITE_API_URL` | The server's address, used for the socket (see [socket.md](socket.md#connecting)) and for REST (see [rest.md](rest.md#addresses)). Format: an absolute `http` or `https` address, optionally with a path, without a query or fragment, for example `https://api.example.com` or `https://example.com/trading`; a single trailing `/` is accepted. Any other value stops `vite build` with a message naming `VITE_API_URL` and the form `https://api.example.com`. Only the build checks it | empty or unset: same origin, through the dev proxy |

The server checks all four of its settings (`PORT`, `HOST`, `CORS_ORIGIN`, `STOCK_COUNT`)
before it listens or starts the simulator; unset settings take the defaults above. If any is
unusable, it prints one message, `Invalid server settings:` followed by one line per unusable
setting with its expected form, prints no stack trace and exits with code 1. If listening fails
(the port is in use, or the host does not have the address), it prints one line,
`Cannot listen on <host>:<port>: <reason>`, and exits with code 1.

`VITE_API_URL` builds both the socket address and every REST address. When it points at
another origin than the page's, set `CORS_ORIGIN` on the server to the page's origin: browsers
check REST responses for CORS, but not WebSockets.

## Conventions

- JSON only. Prices are numbers, times are epoch milliseconds, symbols are upper-case
  strings. No `undefined`: omit an optional field, or send `null` when "no value" matters.
- Socket messages are objects with a `type` field. Each `type` has exactly one shape.
- Errors carry `"code": string` and `"message": string`, with codes listed in the document.
  Some codes add optional fields (for example `symbols` on the socket's `unknown_symbol`).
  REST errors also have an HTTP status (see [rest.md](rest.md#errors)).
- REST endpoints the web app calls live under `/api`; `GET /health` stays at the root (see
  [rest.md](rest.md#addresses)).

## Examples folder

```
examples/rest/<method>-<path>.json        a response, path slashes as dashes, a path
                                          parameter by its name without braces:
                                          get-health.json, get-api-stocks.json,
                                          get-api-stocks-symbol.json
                                          (GET /api/stocks/{symbol}),
                                          get-api-stocks-symbol-history.json
                                          (GET /api/stocks/{symbol}/history)
examples/rest/error-<code>.json           a REST error body, underscores as dashes:
                                          error-bad-request.json, error-not-found.json,
                                          error-internal-error.json
examples/socket/client/<type>.json        what the web app sends
examples/socket/server/<type>.json        what the server sends
examples/socket/client/<type>-<what>.json another example of the same message, when its
                                          optional fields need one of their own:
                                          config-stream.json (a config with every
                                          stream setting), config-rank.json (the
                                          stream settings and the rank settings),
                                          config-summary.json (every setting, the
                                          summary included)
```

Every example of a client message must pass the server's validation, and what the web app
sends must have the fields and types of one of the examples of that message type: a `config`
with only `tickRate` matches `config.json`, one with the stream settings `config-stream.json`,
one that also carries the rank settings `config-rank.json`, one that also carries `summary`
(what the web app sends today) `config-summary.json`.

Examples may be shortened: a list in an example can hold fewer items than a real message or
response (`get-api-stocks-symbol-history.json` has 6 points where a real `1D` answer has 288,
`summary.json` 20 stocks in 3 sectors, with made-up but consistent figures: the sectors'
counts add up to its `count`). A list whose length the document fixes
keeps it: every `spark` in `snapshot.json` has its 32 prices.
Counts, limits and order come from the documents, never from an example. The fields and their
types in an example are complete, so tests compare fields and types, not counts.
