# stock-catalog Specification

## Purpose

Tells clients which stocks the server offers, with the static facts a list needs (symbol,
company name, sector), over REST, so the web app can show every stock before any price arrives.

## Requirements

### Requirement: Stock list endpoint
The server SHALL answer `GET /api/stocks` with status 200 and a JSON object whose `stocks` array
holds exactly one entry per stock of the list asked for: the first `count` stocks of the
universe, or the default list (`STOCK_COUNT`) without `count`. Each entry SHALL have a `symbol`
matching the documented symbol format, a non-empty `name` and a non-empty `sector`, as
documented in `docs/api/rest.md`.

#### Scenario: Default universe
- **GIVEN** the server runs with `STOCK_COUNT` not set
- **WHEN** a client sends `GET /api/stocks`
- **THEN** the status is 200 and the body is JSON
- **AND** `stocks` has as many entries as the default list, each symbol once
- **AND** every entry has a symbol matching the symbol format, a non-empty name and a non-empty
  sector

#### Scenario: Stress universe
- **GIVEN** the server runs with `STOCK_COUNT=5000`
- **WHEN** a client sends `GET /api/stocks`
- **THEN** `stocks` has exactly 5,000 entries with unique symbols

#### Scenario: Same shape as the contract example
- **WHEN** a client sends `GET /api/stocks`
- **THEN** the body and each entry have the same fields and types as
  `docs/api/examples/rest/get-api-stocks.json`

### Requirement: Same stocks as the price socket
Every symbol in a stock list SHALL be accepted by the price socket in a `subscribe` on the same
server run, and the price socket SHALL accept every symbol of the 20,000-stock universe,
whatever list a client fetched.

#### Scenario: Every listed stock can be subscribed
- **GIVEN** the server runs with `STOCK_COUNT=20`
- **WHEN** a client subscribes on the price socket to every symbol from `GET /api/stocks`
- **THEN** the `snapshot` has one quote for each of them
- **AND** no `unknown_symbol` error follows

#### Scenario: Stocks beyond the default list
- **GIVEN** the server runs with `STOCK_COUNT` not set
- **WHEN** a client subscribes to the last symbol of `GET /api/stocks?count=20000`
- **THEN** the `snapshot` has its quote and no `unknown_symbol` error follows

### Requirement: Cheap revalidation
Each stock list response SHALL carry an `ETag` that is the same for the same list and encoding,
on every server start, and different for a different list or encoding, and SHALL carry
`Cache-Control: no-cache`. A request whose `If-None-Match` holds the current `ETag` of the list
and encoding it would get SHALL get status 304 with an empty body.

#### Scenario: List unchanged
- **GIVEN** a `GET /api/stocks` response with `ETag` E
- **WHEN** the client sends `GET /api/stocks` again with `If-None-Match: E`
- **THEN** the status is 304 and the body is empty
- **AND** the response carries the same `ETag` E and `Cache-Control: no-cache`

#### Scenario: Stale tag
- **WHEN** the client sends `GET /api/stocks` with `If-None-Match` holding a tag that is not the
  current one
- **THEN** the status is 200 with the full list and the current `ETag`

#### Scenario: Stable across restarts
- **GIVEN** two server starts with the same `STOCK_COUNT`
- **WHEN** each answers `GET /api/stocks` and `GET /api/stocks?count=20000`
- **THEN** both answers to the same request carry equal `ETag` values

#### Scenario: Different universe, different tag
- **GIVEN** one server start with `STOCK_COUNT` not set and one with `STOCK_COUNT=5000`
- **WHEN** each answers `GET /api/stocks`
- **THEN** the `ETag` values differ

#### Scenario: Different size, different tag
- **WHEN** a client sends `GET /api/stocks?count=1000` with `If-None-Match` holding the `ETag`
  of `GET /api/stocks?count=5000`
- **THEN** the status is 200 with 1,000 stocks and a different `ETag`

#### Scenario: No-cache header
- **WHEN** a client sends `GET /api/stocks`
- **THEN** the response has `Cache-Control: no-cache`

### Requirement: Cross-origin access
When `CORS_ORIGIN` is set, every response under `/api` (including `304` and errors) to a request
within `rest.md`'s request size limit SHALL carry
`Vary: Origin`, and `Access-Control-Allow-Origin` with that origin when the request's `Origin`
header equals it. Requests from any other
origin, and every request while `CORS_ORIGIN` is not set, SHALL get no
`Access-Control-Allow-Origin` header.

#### Scenario: Allowed origin
- **GIVEN** `CORS_ORIGIN` is `https://app.example.com`
- **WHEN** a request to `GET /api/stocks` has `Origin: https://app.example.com`
- **THEN** the response has `Access-Control-Allow-Origin: https://app.example.com` and
  `Vary: Origin`

#### Scenario: Other origin
- **GIVEN** `CORS_ORIGIN` is `https://app.example.com`
- **WHEN** a request to `GET /api/stocks` has `Origin: https://evil.example.com`
- **THEN** the response has no `Access-Control-Allow-Origin` header

#### Scenario: Not configured
- **GIVEN** `CORS_ORIGIN` is not set
- **WHEN** a request to `GET /api/stocks` has any `Origin`
- **THEN** the response has no `Access-Control-Allow-Origin` header

#### Scenario: Invalid setting
- **GIVEN** `CORS_ORIGIN` is set to `not a url`
- **WHEN** the server starts
- **THEN** it does not start and prints a message saying `CORS_ORIGIN` must be an origin such as
  `https://app.example.com`

### Requirement: REST errors use the documented shape
REST error responses under `/api` to a request within `rest.md`'s request size limit SHALL be
JSON objects with a string `code` and a string `message`: `not_found` (404) for a path that does not exist or names a thing that does not
exist, such as a symbol not in the universe; `bad_request` (400) for a request the server cannot
read: a malformed URL, a missing or unusable query parameter, or a body that cannot be parsed on
a route that exists; `internal_error` (500) for an unexpected failure.

#### Scenario: Unknown path
- **WHEN** a client sends `GET /api/nope`
- **THEN** the status is 404 and the body has `code` `not_found` and a string `message`
- **AND** the body has the same fields and types as `docs/api/examples/rest/error-not-found.json`

#### Scenario: Unexpected failure
- **GIVEN** building the stock list throws
- **WHEN** a client sends `GET /api/stocks`
- **THEN** the status is 500 and the body has `code` `internal_error` and a string `message`
- **AND** the body does not contain the error's stack trace
- **AND** the body has the same fields and types as `docs/api/examples/rest/error-internal-error.json`

#### Scenario: Malformed URL
- **WHEN** a client sends `GET /api/%zz`
- **THEN** the status is 400 and the body has `code` `bad_request` and a string `message`
- **AND** the body has the same fields and types as `docs/api/examples/rest/error-bad-request.json`,
  with no other field

#### Scenario: Path names nothing
- **WHEN** a client sends `GET /api/stocks/NOPE/history?range=1D`
- **THEN** the status is 404 and the body has `code` `not_found`
- **AND** the body has the same fields and types as `docs/api/examples/rest/error-not-found.json`

#### Scenario: Unusable query parameter
- **WHEN** a client sends `GET /api/stocks/AAPL/history?range=2D`
- **THEN** the status is 400 and the body has `code` `bad_request`
- **AND** the body has the same fields and types as `docs/api/examples/rest/error-bad-request.json`

### Requirement: REST errors follow one order and name their cause
The server SHALL check a request under `/api` within `rest.md`'s request size limit in this
order: the path can be decoded, an
endpoint exists for the method and path, the things the path names exist, the query parameters
are usable, the body can be read. The first check that fails decides the answer, and the
`message` SHALL describe that cause rather than a generic one.

#### Scenario: Path before query
- **WHEN** a client sends `GET /api/stocks/NOPE/history?range=2D`
- **THEN** the status is 404 and the body has `code` `not_found`

#### Scenario: Message for a missing stock
- **WHEN** a client sends `GET /api/stocks/NOPE/history?range=1D`
- **THEN** the `message` names `NOPE` and does not say the path is not a valid URL

#### Scenario: Message for a bad query parameter
- **WHEN** a client sends `GET /api/stocks/AAPL/history?range=2D`
- **THEN** the `message` names `range` and does not mention a body

#### Scenario: Unreadable body on an existing route
- **WHEN** a client sends a request whose body cannot be parsed to a route that exists for its
  method and path
- **THEN** the status is 400 and the body has `code` `bad_request`
- **AND** the `message` says the body could not be read

### Requirement: List size in the request
`GET /api/stocks` SHALL accept a `count` query parameter: a decimal integer from 1 to 20,000,
written without sign, spaces, decimal point or leading zeros, given at most once. The answer
SHALL hold the first `count` stocks of the universe, in any order. Any other `count` SHALL be
answered 400 `bad_request` with a message naming `count`.

#### Scenario: 20,000 stocks
- **WHEN** a client sends `GET /api/stocks?count=20000`
- **THEN** the status is 200 and `stocks` has exactly 20,000 entries with unique symbols
- **AND** its symbols are the first 20,000 of the universe: the real stocks among them

#### Scenario: Prefix of the universe
- **WHEN** a client sends `GET /api/stocks?count=1000` and `GET /api/stocks?count=5000`
- **THEN** every symbol of the first answer is in the second, with the same name and sector

#### Scenario: Count overrides STOCK_COUNT
- **GIVEN** the server runs with `STOCK_COUNT=5000`
- **WHEN** a client sends `GET /api/stocks?count=151`
- **THEN** `stocks` has exactly 151 entries

#### Scenario: Unusable count
- **WHEN** a client sends `GET /api/stocks` with `count` set to `0`, `20001`, `-5`, `01`,
  `1.5`, `abc`, an empty value, or `count` given twice
- **THEN** the status is 400, the body has code `bad_request` and a message that names `count`
- **AND** the body has the fields of `docs/api/examples/rest/error-bad-request.json`

### Requirement: Compressed list
When a request to `GET /api/stocks` accepts gzip, the server SHALL send the list gzipped with
`Content-Encoding: gzip`; otherwise uncompressed. Every list response SHALL carry
`Vary: Accept-Encoding`. A 20,000-stock list SHALL be at most 300 KB gzipped.

#### Scenario: Gzip accepted
- **WHEN** a client sends `GET /api/stocks?count=20000` with `Accept-Encoding: gzip, br`
- **THEN** the response has `Content-Encoding: gzip` and `Vary: Accept-Encoding`
- **AND** its body is at most 300 KB and gunzips to the same list as an uncompressed answer

#### Scenario: Gzip not accepted
- **WHEN** a client sends `GET /api/stocks?count=1000` with no `Accept-Encoding`
- **THEN** the response has no `Content-Encoding` and its body is JSON

#### Scenario: Revalidation with gzip
- **GIVEN** a gzipped answer to `GET /api/stocks?count=5000` with `ETag` E
- **WHEN** the client sends the same request with `If-None-Match: E` and
  `Accept-Encoding: gzip`
- **THEN** the status is 304 with an empty body

### Requirement: Market cap and average volume
Each stock of `GET /api/stocks` SHALL carry `marketCap` (US dollars, a whole number above 0) and
`averageVolume` (shares per day, a whole number above 0). They SHALL be the same for a stock in
every list size and for the whole server run.

#### Scenario: Fields present
- **WHEN** a client requests `GET /api/stocks?count=151`
- **THEN** every stock has a whole `marketCap` and `averageVolume` above 0
- **AND** `AAPL`'s `marketCap` is above 1,000,000,000,000

#### Scenario: Same in every size
- **WHEN** a client requests `count=151` and `count=20000`
- **THEN** each of the first 151 stocks has the same `marketCap` and `averageVolume` in both

### Requirement: One stock endpoint
The server SHALL answer `GET /api/stocks/{symbol}` for any stock of the universe with status 200
and a JSON object holding the stock's `symbol`, `name`, `sector`, `marketCap` and
`averageVolume`, equal to its stock list entry, and `ranges` with one entry for each of `1D`,
`1W`, `1M` and `1Y`: `first`, `low` and `high`, the first, lowest and highest prices of the
history `GET /api/stocks/{symbol}/history` returns for that range at the same moment.

#### Scenario: A known stock
- **WHEN** a client sends `GET /api/stocks/AAPL`
- **THEN** the status is 200 and the body has the same fields and types as
  `docs/api/examples/rest/get-api-stocks-symbol.json`
- **AND** `name`, `sector`, `marketCap` and `averageVolume` equal AAPL's entry in
  `GET /api/stocks`
- **AND** `ranges` has exactly the keys `1D`, `1W`, `1M` and `1Y`, each with `low` ≤ `first` ≤
  `high` and `low` ≤ `high`

#### Scenario: Figures agree with the history
- **GIVEN** a server whose clock does not move between requests
- **WHEN** a client sends `GET /api/stocks/AAPL` and `GET /api/stocks/AAPL/history?range=1M`
- **THEN** `ranges.1M.first` equals the history's first price, and `ranges.1M.low` and
  `ranges.1M.high` equal its lowest and highest prices

#### Scenario: A stock outside the default list
- **GIVEN** the server's default list holds 151 stocks
- **WHEN** a client asks for a symbol that only the 20,000-stock list holds
- **THEN** the status is 200

### Requirement: One stock endpoint headers and errors
A one-stock response SHALL carry `Cache-Control: public, max-age=60`. A symbol not in the
universe SHALL get 404 with `code` `not_found` and the message "No stock with the symbol"
followed by the symbol as asked, with no `max-age`. The endpoint SHALL send the same CORS
headers as the other `/api` routes.

#### Scenario: Unknown symbol
- **WHEN** a client sends `GET /api/stocks/NOPE`
- **THEN** the answer is 404 with `code` `not_found` and the message "No stock with the symbol
  NOPE", and `Cache-Control` has no `max-age`

#### Scenario: Cache header
- **WHEN** a client sends `GET /api/stocks/AAPL`
- **THEN** the response has `Cache-Control: public, max-age=60`

#### Scenario: Cross-origin
- **GIVEN** `CORS_ORIGIN` is `https://app.example.com`
- **WHEN** a request for `AAPL` and one for `NOPE` both have `Origin: https://app.example.com`
- **THEN** both responses have `Access-Control-Allow-Origin: https://app.example.com` and
  `Vary: Origin`
