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

Every REST address is built the same way, path and query included: for the price history,
`https://api.example.com/api/stocks/BRK.B/history?range=1D`.

## Endpoints

| Method and path | Purpose | Example |
|---|---|---|
| [`GET /health`](#get-health) | Is the server up? Not called by the web app | [`rest/get-health.json`](examples/rest/get-health.json) |
| [`GET /api/stocks`](#get-apistocks) | The server's default stock list: symbol, company name, sector, market cap, average volume | [`rest/get-api-stocks.json`](examples/rest/get-api-stocks.json) |
| [`GET /api/stocks?count={count}`](#list-size-count) | The first `count` stocks of the universe (1 to 20,000), same shape | [`rest/get-api-stocks.json`](examples/rest/get-api-stocks.json) |
| `GET /api/stocks` with `count` unusable or repeated, for example `count=0` or `count=01` | A query parameter the server cannot use: an [error](#errors) | [`rest/error-bad-request.json`](examples/rest/error-bad-request.json) |
| [`GET /api/stocks/{symbol}`](#get-apistockssymbol) | One stock's details and, per range, the first, lowest and highest price of its history | [`rest/get-api-stocks-symbol.json`](examples/rest/get-api-stocks-symbol.json) |
| `GET /api/stocks/{symbol}` with a symbol not in the universe, for example `NOPE` or `aapl` | The path names nothing: an [error](#errors) | [`rest/error-not-found.json`](examples/rest/error-not-found.json) |
| [`GET /api/stocks/{symbol}/history?range={range}`](#get-apistockssymbolhistory) | One stock's simulated price history over a range, ending at its live price | [`rest/get-api-stocks-symbol-history.json`](examples/rest/get-api-stocks-symbol-history.json) |
| `GET /api/stocks/{symbol}/history` with a symbol not in the universe, for example `NOPE` or `aapl` | The path names nothing: an [error](#errors) | [`rest/error-not-found.json`](examples/rest/error-not-found.json) |
| `GET /api/stocks/{symbol}/history` with `range` missing or unusable, for example `range=2D` | A query parameter the server cannot use: an [error](#errors) | [`rest/error-bad-request.json`](examples/rest/error-bad-request.json) |
| any other path under `/api` | No endpoint: an [error](#errors) | [`rest/error-not-found.json`](examples/rest/error-not-found.json) |
| a path under `/api` that cannot be decoded, for example `GET /api/%zz` | A request the server cannot read: an [error](#errors) | [`rest/error-bad-request.json`](examples/rest/error-bad-request.json) |

Responses are JSON (`Content-Type: application/json; charset=utf-8`), except a `304`, which
has no body. The stock list's `200` may be gzipped (see [compression](#compression)); its
`Content-Type` is the same. Only the methods listed here are part of the contract. Paths outside `/api` other
than `/health` and `/ws` are not part of the contract. Query parameters an endpoint does not
document are ignored: the answer is the same as without them.

Examples may be shortened: an example can hold fewer items than a real response (a few history
points instead of 288, five stocks instead of the whole universe). Counts, limits and order come
from this document, never from an example. The fields and their types in an example are
complete.

## GET /health

Is the server up?

Response `200`, example [`examples/rest/get-health.json`](examples/rest/get-health.json):

| Field | Type | Meaning |
|---|---|---|
| `status` | `"ok"` | Always `"ok"` when the server answers |

## GET /api/stocks

A list of stocks from the server's universe, with the facts a list needs. No prices: live prices
come only over the [price socket](socket.md).

Request, for example `GET /api/stocks` or `GET /api/stocks?count=20000`:

| Part | Name | Type | Meaning |
|---|---|---|---|
| query | `count` | decimal integer | Optional. How many stocks: the answer holds the first `count` stocks of the [universe](#which-stocks). See [list size](#list-size-count). Without it, the answer is the default list (`STOCK_COUNT`) |

Response `200`, example [`examples/rest/get-api-stocks.json`](examples/rest/get-api-stocks.json)
(the same example with and without `count`):

| Field | Type | Meaning |
|---|---|---|
| `stocks` | [Stock](#stock)[] | One entry per stock of the list asked for, each symbol once: the first `count` stocks of the universe, or the default list without `count`. The order is not significant: clients sort the list themselves |

### Stock

Not a response: the shape of one entry in `stocks`.

| Field | Type | Meaning |
|---|---|---|
| `symbol` | string | The stock's symbol, matching the [symbol format](socket.md#limits-and-defaults) (`AAPL`, `BRK.B`). The key of the stock: the same string the price socket uses |
| `name` | string | The company name, for display, not empty (`Apple Inc.`). Can hold spaces, dots, `&` and `'` |
| `sector` | string | The sector, for display and sorting, not empty (`Technology`). Today one of `Technology`, `Communication Services`, `Consumer Discretionary`, `Consumer Staples`, `Financials`, `Health Care`, `Industrials`, `Energy`, `Utilities`, `Real Estate`, `Materials`. Not a closed list: within version 1 the server may send other sectors, and clients must accept them |
| `marketCap` | integer | The company's market capitalisation in US dollars, a whole number above 0 (`3480000000000` for $3.48 trillion). **Simulated:** approximate real figures for the 151 real stocks, generated ones for the others. Fixed for the server run: it does not follow the live price. Optional for readers: a server from before this addition does not send it (see [below](#market-cap-and-average-volume)) |
| `averageVolume` | integer | The stock's average daily trading volume in shares, a whole number above 0 (`52000000`). **Simulated** like `marketCap` and fixed for the server run. It is the scale for the live `volume` of [quotes](socket.md#quote) (a stock's volume over a whole simulated 6.5 hour session is about this number). Optional for readers, like `marketCap` |

#### Market cap and average volume

- **Simulated, not real.** The figures for the 151 real stocks are rounded approximations of
  real ones, for a realistic look only; the generated stocks get figures from a seeded spread
  (market caps from about 500 million to 50 billion dollars). Nothing here is market data.
- **The same in every list.** A stock has the same `marketCap` and `averageVolume` in every list
  size (`count=151`, `count=20000`, the default list) and for the whole server run, like its
  name and sector. Both are part of the body, so they count in its [`ETag`](#entity-tags) and
  [compression](#compression).
- **Older servers.** A server from before this addition sends neither field. Clients accept a
  stock without them and show `—` where they would be used (the web app's Market cap column).

### Which stocks

- **The universe.** The server always simulates a universe of exactly 20,000 stocks, in a fixed
  order that is the same on every start: the 151 real stocks first, then generated ones (`Z`
  and four letters, for example `ZABCD`). Stock *k* of the universe is the same stock whatever
  list a client asks for, so every list is a prefix of the universe: the symbols, names,
  sectors, market caps and average volumes of `count=1000` are all in `count=5000`, unchanged.
- **The default list.** Without `count` the answer is the first `STOCK_COUNT` stocks of the
  universe (see [README.md](README.md#running-each-app-on-its-own)): 1 to 20,000, default 151,
  the real stocks.
- **Every listed stock can be subscribed.** Every symbol in any list, and every other symbol of
  the universe, is accepted by the price socket in a [`subscribe`](socket.md#subscribe) on the
  same server run, whatever list the client fetched. No symbol outside the universe is.
- The universe and the default list do not change while the server runs.

### List size (`count`)

- **Form.** A decimal integer from 1 to 20,000, written without sign, spaces, decimal point or
  leading zeros (`1`, `151`, `20000`), given at most once. Read after the query is
  percent-decoded.
- **Unusable `count`** is answered `400 bad_request` (example
  [`rest/error-bad-request.json`](examples/rest/error-bad-request.json)) with a `message` that
  names `count`: `0`, `20001`, `-5`, `+5`, `01`, `1.5`, `1e3`, `abc`, an empty value (`count=`)
  and `count` given twice (`count=151&count=151`) are all refused. The check comes before the
  [revalidation](#revalidation): an unusable `count` gets the `400` whatever `If-None-Match`
  holds.
- `count` overrides `STOCK_COUNT`: with `STOCK_COUNT=5000`, `count=151` answers 151 stocks.
  `count` equal to `STOCK_COUNT` answers the same body as no `count`.
- **Older servers.** A server from before this addition ignores `count` (as any query
  parameter it does not document) and answers its whole list. Clients show the stocks they
  receive and do not assume the answer holds `count` entries.

### Compression

- **When.** The server sends the `200` gzipped when the request's `Accept-Encoding` header has
  an entry whose coding is `gzip` (any case) and whose `q` weight, if given, is not 0 (`q=0`,
  `q=0.0`, `q=0.00` and `q=0.000` refuse gzip). `Accept-Encoding: gzip, deflate, br, zstd` (what
  browsers send) and `gzip;q=0.5` get gzip; no `Accept-Encoding`, `br` alone, `gzip;q=0`,
  `x-gzip` and `*` get the uncompressed body. The server offers no other coding.
- **Gzipped answer:** header `Content-Encoding: gzip`; the body is the gzip (RFC 1952) of the
  uncompressed body, byte for byte the same JSON once decompressed. A 20,000-stock list is at
  most 300 KB gzipped (about 127 KB measured).
- **Uncompressed answer:** no `Content-Encoding` header; the body is the JSON itself.
- Only the stock list's `200` is ever compressed: not its `304` (no body), not errors, not
  other endpoints.
- The web app does nothing for this: browsers send `Accept-Encoding` themselves and hand the
  decompressed body to `fetch`.

### Revalidation

The list is cached by clients and checked again cheaply. Headers of the `200`:

| Header | Value | Meaning |
|---|---|---|
| `ETag` | an entity tag: a string in double quotes, see [entity tags](#entity-tags) | Identifies the body sent (the list and its encoding). Opaque to clients: they compare it, never parse it |
| `Cache-Control` | `no-cache` | Caches may keep the response, but must check with the server before each use |
| `Vary` | `Accept-Encoding` (with `CORS_ORIGIN` set, `Origin, Accept-Encoding`: see [cross-origin requests](#cross-origin-requests)) | The body depends on `Accept-Encoding`, so a cache keeps one copy per encoding |

A request may carry:

| Request header | Value | Meaning |
|---|---|---|
| `If-None-Match` | one or more entity tags separated by commas, or `*` | The tags of the copies the client holds. When one of them equals the `ETag` of the answer this request would get (the list it asks for, in the encoding chosen by [compression](#compression)), a `W/` prefix being ignored, or the value is `*`, the answer is `304` |

Response `304 Not Modified`: no body, no `Content-Encoding`, and the same `ETag`,
`Cache-Control` and `Vary` headers the `200` to the same request would have. Any other
`If-None-Match` gets a normal `200` with the full list and its `ETag`: a tag of another list
size, or of the same list in the other encoding, is not a match.

#### Entity tags

One tag per list and per encoding:

| Answer | `ETag` |
|---|---|
| Uncompressed | `"<h>"`: *h* is the first 16 lower-case hexadecimal digits of the SHA-256 of the uncompressed body, for example `"5d41402abc4b2a76"` |
| Gzipped | `"<h>-gzip"`: the same *h* (from the uncompressed body), then `-gzip`, inside the quotes, for example `"5d41402abc4b2a76-gzip"` |

So a tag depends only on the list and the encoding: the same list gives the same tag on every
server start, a different list a different tag. The default list and `count` equal to
`STOCK_COUNT` have the same tag. Without `count` and without `Accept-Encoding`, the body and the
`ETag` are byte for byte what this endpoint sent before `count` and compression were added,
apart from the `marketCap` and `averageVolume` of each stock, added later. The
form is fixed so the server can be tested exactly; clients still treat tags as opaque.

The web app does not set `If-None-Match` itself. It fetches with the browser's default cache
mode: the browser's HTTP cache adds the header, receives the `304` and hands the stored body to
the web app as a `200`. A header set in code would make a cross-origin request need a CORS
preflight, which the server does not support.

## GET /api/stocks/{symbol}/history

The simulated price history of one stock over a range: one point per interval, oldest first,
the last one ending at the stock's live price, so that a chart of it agrees with the price the
[price socket](socket.md) sends. The server keeps no stored history: it computes the points on
each request (see [determinism](#determinism)).

Request, for example `GET /api/stocks/AAPL/history?range=1D`:

| Part | Name | Type | Meaning |
|---|---|---|---|
| path | `symbol` | string | A symbol of the universe: one of the `symbol` values of [`GET /api/stocks?count=20000`](#which-stocks) on the same server run (so any symbol of any list, the default one included), the same string the price socket uses (`AAPL`, `BRK.B`). Compared exactly, case included, after the path is decoded: `aapl` is not `AAPL`. Symbols need no percent-encoding, so clients put them in the path as they are |
| query | `range` | `"1D"` \| `"1W"` \| `"1M"` \| `"1Y"` | Required, exactly once, one of the values of the [range table](#ranges), upper-case exactly (`1D`, not `1d`) |

Other query parameters are ignored: `?range=1D&foo=bar` gets the same answer as `?range=1D`.

Response `200`, example
[`examples/rest/get-api-stocks-symbol-history.json`](examples/rest/get-api-stocks-symbol-history.json)
(shortened to 6 points):

| Field | Type | Meaning |
|---|---|---|
| `symbol` | string | The symbol of the path |
| `range` | `"1D"` \| `"1W"` \| `"1M"` \| `"1Y"` | The `range` of the request |
| `intervalMs` | integer | The length of one interval in milliseconds, from the [range table](#ranges): `300000` for `1D` |
| `points` | [Point](#point)[] | Exactly the range's point count from the [range table](#ranges), oldest first, one per interval, with no gap: each `ts` is `intervalMs` after the previous one |

### Point

Not a response: the shape of one entry in `points`. A point is one interval.

| Field | Type | Meaning |
|---|---|---|
| `ts` | integer | Epoch milliseconds of the start of the interval: a multiple of `intervalMs`. Intervals are counted from the Unix epoch, so they are aligned in UTC (`1Y` points start at midnight UTC) |
| `price` | number | The price in US dollars at the end of the interval, at least `0.01`, at most two decimals. For the last point, the interval still running, it is the current price (see [what the points mean](#what-the-points-mean)) |

As for socket quotes, the server guarantees the decimals; readers check types and
`price > 0`, and do not reject a point for having more decimals.

### Ranges

| `range` | `intervalMs` | Points | Covers | Step limit | Band around the last price | `Cache-Control` of the `200` |
|---|---|---|---|---|---|---|
| `1D` | `300000` (5 minutes) | 288 | 24 hours | 0.5 % | 5 % | `public, max-age=60` |
| `1W` | `1800000` (30 minutes) | 336 | 7 days | 1 % | 10 % | `public, max-age=300` |
| `1M` | `7200000` (2 hours) | 360 | 30 days | 2 % | 20 % | `public, max-age=900` |
| `1Y` | `86400000` (1 day) | 365 | 365 days | 4 % | 50 % | `public, max-age=3600` |

- **Covers:** points times `intervalMs`. The points are the intervals up to and including the
  one that holds the time of the request; that last one is still running, so the history
  reaches from the start of the first interval to the time of the request.
- **Step limit:** between two consecutive points, the price moves by at most this share of
  the earlier point's price (`|later / earlier − 1|`), allowing for rounding to cents.
- **Band:** every point's price is within this share of the last point's price, apart from the
  `0.01` floor.

Within version 1 the server may add ranges (a new row here). A client only receives the range
it asked for.

### What the points mean

- **The last point is now.** Its `ts` is the largest multiple of `intervalMs` that is not after
  the time of the request, read from the server's clock. Its `price` is the stock's current
  simulated price: the same `price` a [`snapshot`](socket.md#snapshot) sent at that moment
  carries for the symbol. A chart of the history therefore ends at the live price.
- **Earlier points** carry the price at the end of their interval.
- **The simulated market trades around the clock:** no gaps for nights, weekends or holidays.
- **Quotes and points share the server's clock.** A [quote](socket.md#quote) with time `ts`
  falls in the interval that starts at `floor(ts / intervalMs) × intervalMs`. A client that
  keeps a chart live moves the last point to each newer quote of the same interval, and adds a
  point when a quote falls in a later interval.

### Determinism

- For the same symbol, range, interval of the request and current price, the server answers
  the same points, on every request and on every server start.
- The points are not stored: the whole series is scaled so that it ends at the current price.
  Two answers can therefore carry different prices for the same `ts`. The relative step between
  two given consecutive intervals (`later / earlier`) is the same in every answer that holds
  both, to within rounding to cents: the past keeps its shape. A client replaces its points with
  each answer and does not merge points of different answers.
- Different stocks get different paths.
- The four ranges are computed independently: the last day of a `1W` history is not the `1D`
  history.

### Headers

Headers of the `200`:

| Header | Value | Meaning |
|---|---|---|
| `Cache-Control` | `public, max-age=N`, with N from the [range table](#ranges): 60, 300, 900 or 3600 | Browsers and shared caches may reuse the response for N seconds without asking again. A client may treat a history as fresh for that long |

- Error responses of this endpoint (`400`, `404`, `500`) carry no `Cache-Control` with a
  `max-age`: they are not reused.
- No `ETag`: once `max-age` has passed, a client fetches the history again in full.
- The [CORS headers](#cross-origin-requests) are on every response, `200` and errors alike,
  for any request within the [request size limit](#request-size-limit).

### Errors of this endpoint

The server checks the symbol before `range` (see the [order of checks](#order-of-checks)).

| Case | Status | `code` | Example |
|---|---|---|---|
| The symbol is not in the universe, in any form: unknown (`NOPE`), not upper-case (`aapl`), or too long to be a symbol, for any request within the [request size limit](#request-size-limit) | 404 | `not_found` | [`rest/error-not-found.json`](examples/rest/error-not-found.json) |
| The symbol is known and `range` is missing, empty (`range=`), not one of the values exactly (`range=1d`, `range=2D`), or given more than once (`range=1D&range=1W`) | 400 | `bad_request` | [`rest/error-bad-request.json`](examples/rest/error-bad-request.json) |
| Both at once, for example `GET /api/stocks/NOPE/history?range=2D` | 404 | `not_found` | [`rest/error-not-found.json`](examples/rest/error-not-found.json) |
| An unexpected failure | 500 | `internal_error` | [`rest/error-internal-error.json`](examples/rest/error-internal-error.json) |
| The request line and headers are over the [request size limit](#request-size-limit), for example a symbol of about 20,000 characters | 431 | none: the server never reads the request | none |

The bodies have exactly the fields of [errors](#errors). The `message` names the cause: the
symbol for a `404`, `range` for a `400`.

## GET /api/stocks/{symbol}

One stock's details and, for each [range](#ranges), the first price, the lowest and the highest
price of its history: what a stock page needs before the user picks a range, in one small
answer, without the [stock list](#get-apistocks) or the four histories. Added in version 1
(an addition: nothing else changed).

Request, for example `GET /api/stocks/AAPL`:

| Part | Name | Type | Meaning |
|---|---|---|---|
| path | `symbol` | string | A symbol of the universe, exactly as for [the history](#get-apistockssymbolhistory): any `symbol` of [`GET /api/stocks?count=20000`](#which-stocks) on the same server run, compared exactly, case included (`aapl` is not `AAPL`), with no percent-encoding needed |

The endpoint documents no query parameter; any given is ignored.

Response `200`, example
[`examples/rest/get-api-stocks-symbol.json`](examples/rest/get-api-stocks-symbol.json)
(complete):

| Field | Type | Meaning |
|---|---|---|
| `symbol` | string | The symbol of the path |
| `name` | string | As in the stock's [list entry](#stock) |
| `sector` | string | As in the stock's list entry |
| `marketCap` | integer | As in the stock's list entry. Always sent by this endpoint |
| `averageVolume` | integer | As in the stock's list entry. Always sent by this endpoint |
| `ranges` | object | One [range figures](#range-figures) object per range of the [range table](#ranges), keyed by `range` (`"1D"`, `"1W"`, `"1M"`, `"1Y"`) |

`name`, `sector`, `marketCap` and `averageVolume` are equal to the stock's entry in every
stock list of the same server run.

### Range figures

Not a response: the shape of one value in `ranges`. It describes the history
[`GET /api/stocks/{symbol}/history?range={range}`](#get-apistockssymbolhistory) would answer at
the moment of this request.

| Field | Type | Meaning |
|---|---|---|
| `first` | number | The `price` of that history's first point, in US dollars |
| `low` | number | The lowest `price` of its points |
| `high` | number | The highest `price` of its points |

- **Same moment, same numbers.** The server builds the figures from the same histories, for the
  same interval of the request and the same current price (see [determinism](#determinism)). A
  history requested in the same interval with the same current price has exactly these
  `first`, `low` and `high`.
- **The last point is now,** as in every history, so `low` ≤ current price ≤ `high`, and
  `low` ≤ `first` ≤ `high`.
- **A change over a range** is `(price / first − 1) × 100` for a later price. A client that
  follows the live price widens `low` and `high` with it.
- Prices have at most two decimals, like history points. Within version 1 the server may add
  ranges (a new key, a new row in the range table); clients ignore keys they do not know.

### Headers of this endpoint

| Header | Value | Meaning |
|---|---|---|
| `Cache-Control` | `public, max-age=60` | The shortest history lifetime (`1D`'s): the `1D` figures move with each 5-minute interval. A client may treat the answer as fresh for 60 seconds |

- Error responses carry no `Cache-Control` with a `max-age`.
- No `ETag` and no compression: the body is a few hundred bytes.
- The [CORS headers](#cross-origin-requests) are on every response, `200` and errors alike,
  within the [request size limit](#request-size-limit).

### Errors of the one-stock endpoint

| Case | Status | `code` | Example |
|---|---|---|---|
| The symbol is not in the universe, in any form (`NOPE`, `aapl`, too long to be a symbol), for any request within the [request size limit](#request-size-limit). The `message` is "No stock with the symbol" followed by the symbol as asked | 404 | `not_found` | [`rest/error-not-found.json`](examples/rest/error-not-found.json) |
| An unexpected failure | 500 | `internal_error` | [`rest/error-internal-error.json`](examples/rest/error-internal-error.json) |
| The request line and headers are over the [request size limit](#request-size-limit) | 431 | none: the server never reads the request | none |

## Cross-origin requests

When the web app is served from another origin than the server (`VITE_API_URL` set), the
browser checks REST responses for CORS. The server allows one origin, set with `CORS_ORIGIN`
(see [README.md](README.md#running-each-app-on-its-own) for its format). These headers are on
every response under `/api`, including `304` and errors, for any request within the
[request size limit](#request-size-limit):

| Header | Sent when | Value |
|---|---|---|
| `Vary` | `CORS_ORIGIN` is set | `Origin`. On the stock list's `200` and `304`, which also vary by encoding, one header `Vary: Origin, Accept-Encoding` (see [revalidation](#revalidation)). `Vary` is a comma-separated list: readers look for the names in it, in any order and case |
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

Every error response under `/api`, for any request within the
[request size limit](#request-size-limit), is a JSON object with these fields. Each code has
its own example, linked from the [error codes](#error-codes) table. Error responses carry the
[CORS headers](#cross-origin-requests) like any other response under `/api`.

| Field | Type | Meaning |
|---|---|---|
| `code` | string | One of the [error codes](#error-codes) below |
| `message` | string | A short English explanation for developers and logs. It describes the cause the [order of checks](#order-of-checks) found, not a generic one: for example it names the unknown symbol, or the query parameter that cannot be used. Not for program logic; its wording can change. Never holds a stack trace or other internals |

### Error codes

| `code` | Status | Sent when | Example |
|---|---|---|---|
| `bad_request` | 400 | The server cannot read or use the request: its path under `/api` cannot be decoded (a `%` not followed by two hexadecimal digits, for example `GET /api/%zz`); or a query parameter the endpoint needs is missing or unusable (for example `range` on [the history](#errors-of-this-endpoint): missing, empty, unknown, wrong case or repeated); or an optional query parameter the endpoint documents is given but unusable (`count` on [the stock list](#list-size-count): out of range, not in the accepted form, empty or repeated); or it has a body that cannot be parsed on an endpoint that exists for its method and path. No endpoint takes a body today. Query parameters an endpoint does not document are ignored, never an error | [`rest/error-bad-request.json`](examples/rest/error-bad-request.json) |
| `not_found` | 404 | The request can be read, but there is no endpoint for this method and path under `/api`, for example `GET /api/nope`, or `OPTIONS /api/stocks`; or the path names something that does not exist, for example a symbol not in the universe in any form (`GET /api/stocks/NOPE`, `GET /api/stocks/NOPE/history`, `GET /api/stocks/aapl/history`, or a symbol too long to be one, for any request within the [request size limit](#request-size-limit)). Any other client error on a request with no endpoint (a body that cannot be parsed, too large, of an unknown media type) is also `not_found`: the missing endpoint is the answer | [`rest/error-not-found.json`](examples/rest/error-not-found.json) |
| `internal_error` | 500 | An unexpected failure while answering, for example building the stock list threw. The body says nothing about the cause | [`rest/error-internal-error.json`](examples/rest/error-internal-error.json) |

No REST error code adds fields to `code` and `message` today.

### Order of checks

The server checks a request under `/api` in this order. The first check that fails decides the
answer, and its `message` describes that cause:

| # | Check | When it fails |
|---|---|---|
| 1 | The path can be decoded | `bad_request` (it cannot be matched to an endpoint) |
| 2 | An endpoint exists for the method and path | `not_found` |
| 3 | The things the path names exist (the symbol of the one-stock endpoint or of the history) | `not_found` |
| 4 | The query parameters the endpoint needs are usable (the history's `range`), and the optional ones it documents, when given (the stock list's `count`) | `bad_request` |
| 5 | The body can be read | `bad_request` |

So `GET /api/stocks/NOPE/history?range=2D` is `404 not_found`: the path is checked before the
query. An unexpected failure at any point is `500 internal_error`.

Within version 1 the server may add codes. A client that does not know a code goes by the
HTTP status. Clients must not depend on an error body at all: a proxy in front of the server
can answer with errors of its own (`502`, `504`) in another shape.

### Request size limit

The server's HTTP layer reads at most 16 KB (16,384 bytes, Node's default) of a request's
request line and headers together; the path and query are part of the request line. A request
over that limit is answered `431 Request Header Fields Too Large` before the server reads it, on
any path, so none of the [order of checks](#order-of-checks) applies:

- The body is the HTTP layer's own, not the [error](#errors) body: it has no `code`.
- It carries no [CORS headers](#cross-origin-requests), so a page on another origin sees a
  failed request, not the `431`.
- The server closes the connection after the answer.

Every request within the limit is read and answered as this document says: an unknown symbol,
however long, gets `404 not_found` (see [errors of the history](#errors-of-this-endpoint)). A
symbol of about 20,000 characters is over the limit and gets this `431`. A symbol of the
documented format (at most 10 characters) never comes near it.
