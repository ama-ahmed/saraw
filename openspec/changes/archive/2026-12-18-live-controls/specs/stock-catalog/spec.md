# Spec Delta

## MODIFIED Requirements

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

## ADDED Requirements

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
