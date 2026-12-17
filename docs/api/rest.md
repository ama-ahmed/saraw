# REST API (protocol version 1)

The server's HTTP endpoints. Rules for changing this document are in [README.md](README.md).

## Addresses

REST endpoints the web app calls live under `/api`. `GET /health` stays at the root: it is
for infrastructure (load balancers, uptime checks), and the web app does not call it. The
price socket is at `/ws` ([socket.md](socket.md#connecting)). All of them are on the same
host and port (`8080` in local development).

How the web app builds a REST address, here for `GET /api/stocks`:

| `VITE_API_URL` | REST address |
|---|---|
| empty (default) | The page's own origin plus the path. In development `http://localhost:5173/` gives `http://localhost:5173/api/stocks`; the Vite dev server proxies `/api` to the server unchanged |
| a URL, for example `https://api.example.com` | That URL without a trailing slash, plus the path: `https://api.example.com/api/stocks`. If that is another origin than the page's, the server must allow the page's origin with `CORS_ORIGIN` (see [cross-origin requests](#cross-origin-requests)) |

## Endpoints

| Method and path | Purpose | Example |
|---|---|---|
| [`GET /health`](#get-health) | Is the server up? Not called by the web app | [`rest/get-health.json`](examples/rest/get-health.json) |
| [`GET /api/stocks`](#get-apistocks) | Every stock the server offers: symbol, company name, sector | [`rest/get-api-stocks.json`](examples/rest/get-api-stocks.json) |
| any other path under `/api` | No endpoint: an [error](#errors) | [`rest/error-not-found.json`](examples/rest/error-not-found.json) |

Responses are JSON (`Content-Type: application/json; charset=utf-8`), except a `304`, which
has no body. Only the methods listed here are part of the contract. Paths outside `/api` other
than `/health` and `/ws` are not part of the contract.

## GET /health

Is the server up?

Response `200`, example [`examples/rest/get-health.json`](examples/rest/get-health.json):

| Field | Type | Meaning |
|---|---|---|
| `status` | `"ok"` | Always `"ok"` when the server answers |

## GET /api/stocks

Every stock in the server's universe, with the facts a list needs. No prices: live prices
come only over the [price socket](socket.md).

Response `200`, example [`examples/rest/get-api-stocks.json`](examples/rest/get-api-stocks.json):

| Field | Type | Meaning |
|---|---|---|
| `stocks` | [Stock](#stock)[] | One entry per stock in the universe, each symbol once. The order is not significant: clients sort the list themselves |

### Stock

Not a response: the shape of one entry in `stocks`.

| Field | Type | Meaning |
|---|---|---|
| `symbol` | string | The stock's symbol, matching the [symbol format](socket.md#limits-and-defaults) (`AAPL`, `BRK.B`). The key of the stock: the same string the price socket uses |
| `name` | string | The company name, for display, not empty (`Apple Inc.`). Can hold spaces, dots, `&` and `'` |
| `sector` | string | The sector, for display and sorting, not empty (`Technology`). Today one of `Technology`, `Communication Services`, `Consumer Discretionary`, `Consumer Staples`, `Financials`, `Health Care`, `Industrials`, `Energy`, `Utilities`, `Real Estate`, `Materials`. Not a closed list: within version 1 the server may send other sectors, and clients must accept them |

Which stocks:

- The symbols in `stocks` are exactly the symbols the price socket accepts in a
  [`subscribe`](socket.md#subscribe) on the same server run: every listed stock can be
  subscribed, and no other symbol is in the universe.
- The default universe has 151 real stocks. `STOCK_COUNT` (see
  [README.md](README.md#running-each-app-on-its-own)) sets 1 to 5,000: the first real stocks,
  then generated ones. The list does not change while the server runs.

### Revalidation

The list is cached by clients and checked again cheaply. Headers of the `200`:

| Header | Value | Meaning |
|---|---|---|
| `ETag` | an entity tag: a string in double quotes, for example `"5d41402abc4b2a76"` | Identifies the body. It depends only on the list: the same universe gives the same tag on every server start, a different universe a different tag. Opaque: clients compare it, never parse it |
| `Cache-Control` | `no-cache` | Caches may keep the response, but must check with the server before each use |

A request may carry:

| Request header | Value | Meaning |
|---|---|---|
| `If-None-Match` | one or more entity tags separated by commas, or `*` | The tags of the copies the client holds. When one of them equals the current `ETag` (a `W/` prefix is ignored), or the value is `*`, the answer is `304` |

Response `304 Not Modified`: no body, and the same `ETag` and `Cache-Control` headers a `200`
would have. Any other `If-None-Match` gets a normal `200` with the full list and the current
`ETag`.

The web app does not set `If-None-Match` itself. It fetches with the browser's default cache
mode: the browser's HTTP cache adds the header, receives the `304` and hands the stored body to
the web app as a `200`. A header set in code would make a cross-origin request need a CORS
preflight, which the server does not support.

## Cross-origin requests

When the web app is served from another origin than the server (`VITE_API_URL` set), the
browser checks REST responses for CORS. The server allows one origin, set with `CORS_ORIGIN`
(see [README.md](README.md#running-each-app-on-its-own) for its format). These headers are on
every response under `/api`, including `304` and errors:

| Header | Sent when | Value |
|---|---|---|
| `Vary` | `CORS_ORIGIN` is set | `Origin` |
| `Access-Control-Allow-Origin` | `CORS_ORIGIN` is set and the request's `Origin` header equals it exactly | That origin, for example `https://app.example.com` |

- A request from any other origin, or without an `Origin` header, gets no
  `Access-Control-Allow-Origin`.
- While `CORS_ORIGIN` is not set, neither header is sent.
- One origin only: no list, no `*`, no credentials (`Access-Control-Allow-Credentials` is never
  sent; the web app sends no cookies).
- No preflight. The web app only sends simple `GET` requests with no custom headers, which
  need none. An `OPTIONS` request under `/api` gets `404` with `not_found`, like any request
  with no endpoint.
- `GET /health` and the price socket are not affected. Browsers do not apply CORS to
  WebSockets ([socket.md](socket.md#connecting)).

## Errors

Every error response under `/api` is a JSON object with these fields. Example (a `not_found`
error): [`examples/rest/error-not-found.json`](examples/rest/error-not-found.json).

| Field | Type | Meaning |
|---|---|---|
| `code` | string | One of the [error codes](#error-codes) below |
| `message` | string | A short English explanation for developers and logs. Not for program logic; its wording can change. Never holds a stack trace or other internals |

### Error codes

| `code` | Status | Sent when |
|---|---|---|
| `not_found` | 404 | No endpoint for this method and path under `/api`, for example `GET /api/nope` |
| `internal_error` | 500 | An unexpected failure while answering, for example building the stock list threw. The body says nothing about the cause |

Within version 1 the server may add codes. A client that does not know a code goes by the
HTTP status. Clients must not depend on an error body at all: a proxy in front of the server
can answer with errors of its own (`502`, `504`) in another shape.

## Coming next

The price history endpoint is added under `/api` by the stock detail feature.
