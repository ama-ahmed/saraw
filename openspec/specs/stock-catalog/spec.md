# stock-catalog Specification

## Purpose

Tells clients which stocks the server offers, with the static facts a list needs (symbol,
company name, sector), over REST, so the web app can show every stock before any price arrives.

## Requirements

### Requirement: Stock list endpoint
The server SHALL answer `GET /api/stocks` with status 200 and a JSON object whose `stocks` array
holds exactly one entry per stock in the universe. Each entry SHALL have a `symbol` matching the
documented symbol format, a non-empty `name` and a non-empty `sector`, as documented in
`docs/api/rest.md`.

#### Scenario: Default universe
- **GIVEN** the server runs with `STOCK_COUNT` not set
- **WHEN** a client sends `GET /api/stocks`
- **THEN** the status is 200 and the body is JSON
- **AND** `stocks` has as many entries as the universe, each symbol once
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
The symbols in the stock list SHALL be exactly the symbols the price socket accepts in a
`subscribe` on the same server run.

#### Scenario: Every listed stock can be subscribed
- **GIVEN** the server runs with `STOCK_COUNT=20`
- **WHEN** a client subscribes on the price socket to every symbol from `GET /api/stocks`
- **THEN** the `snapshot` has one quote for each of them
- **AND** no `unknown_symbol` error follows

### Requirement: Cheap revalidation
The stock list response SHALL carry an `ETag` that is the same for the same universe, on every
server start, and different for a different universe, and SHALL carry `Cache-Control: no-cache`.
A request whose `If-None-Match` holds the current `ETag` SHALL get status 304 with an empty body.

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
- **WHEN** each answers `GET /api/stocks`
- **THEN** both `ETag` values are equal

#### Scenario: Different universe, different tag
- **GIVEN** one server start with `STOCK_COUNT` not set and one with `STOCK_COUNT=5000`
- **WHEN** each answers `GET /api/stocks`
- **THEN** the `ETag` values differ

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
