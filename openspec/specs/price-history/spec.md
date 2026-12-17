# price-history Specification

## Purpose

Gives each stock a simulated price history over REST, per range, that ends at the stock's live
price, so the web app can draw a chart that agrees with the price the socket sends.

## Requirements

### Requirement: History endpoint
The server SHALL answer `GET /api/stocks/{symbol}/history?range={range}` for every stock in the
universe and every documented range with status 200 and a JSON object holding `symbol`, `range`,
`intervalMs` and `points`, each point an object with an integer `ts` and a number `price`, as
documented in `docs/api/rest.md`.

#### Scenario: One week of AAPL
- **WHEN** a client sends `GET /api/stocks/AAPL/history?range=1W`
- **THEN** the status is 200 and the body is JSON
- **AND** `symbol` is `AAPL`, `range` is `1W` and `intervalMs` is 1,800,000

#### Scenario: Symbol with a dot
- **WHEN** a client sends `GET /api/stocks/BRK.B/history?range=1D`
- **THEN** the status is 200 and `symbol` is `BRK.B`

#### Scenario: Same shape as the contract example
- **WHEN** a client sends `GET /api/stocks/AAPL/history?range=1D`
- **THEN** the body and each point have the same fields and types as
  `docs/api/examples/rest/get-api-stocks-symbol-history.json`

#### Scenario: Extra query parameters are ignored
- **WHEN** a client sends `GET /api/stocks/AAPL/history?range=1D&foo=bar`
- **THEN** the status is 200 with the same body as without `foo`

### Requirement: One point per interval
Each range SHALL have a fixed interval and point count: 1D 5 minutes and 288 points, 1W 30
minutes and 336, 1M 2 hours and 360, 1Y 1 day and 365. Points SHALL be oldest first; each `ts`
SHALL be the start of its interval, a multiple of `intervalMs`, one interval after the previous
one; the last point SHALL be the interval that holds the time of the request.

#### Scenario: Counts and spacing per range
- **GIVEN** the server's clock reads a time T
- **WHEN** a client asks for the history of `AAPL` with each range
- **THEN** 1D has 288 points 300,000 ms apart, 1W 336 points 1,800,000 ms apart, 1M 360 points
  7,200,000 ms apart and 1Y 365 points 86,400,000 ms apart
- **AND** every `ts` is a multiple of the range's `intervalMs`
- **AND** the last point's `ts` is the largest multiple of `intervalMs` that is not after T

### Requirement: History ends at the live price
The last point's price SHALL be the stock's current simulated price at the time of the request:
the same price the price socket would send in a `snapshot` at that moment.

#### Scenario: Last point equals the live price
- **GIVEN** the simulator has moved `AAPL` away from its reference price and holds it still
- **WHEN** a client asks for the history of `AAPL` with each range
- **THEN** the last point's price of each equals the price of `AAPL` in a `snapshot` sent at
  the same moment

### Requirement: Deterministic history
For the same symbol, range, interval and current price, the server SHALL answer the same
points, on every request and every server start. The relative step between two given
consecutive intervals SHALL be the same in every answer that holds both, to within rounding to
cents. Different stocks SHALL get different paths.

#### Scenario: Same moment, same answer
- **GIVEN** the server's clock and prices do not move
- **WHEN** a client asks twice for the history of `AAPL` with range `1W`
- **THEN** both bodies are identical

#### Scenario: Same answer after a restart
- **GIVEN** two server starts whose clock reads the same time and whose `AAPL` price is the same
- **WHEN** each answers the history of `AAPL` with range `1M`
- **THEN** both bodies are identical

#### Scenario: The past keeps its shape
- **GIVEN** a history of `AAPL` with range `1D` at time T
- **WHEN** a second one is asked at T plus 10 minutes, after the price has moved
- **THEN** for every two consecutive intervals present in both, the ratio of the second price
  to the first is the same in both, to within rounding to cents

#### Scenario: Different stocks, different paths
- **WHEN** a client asks for the histories of `AAPL` and `MSFT` with range `1W`
- **THEN** the sequences of relative steps between consecutive points differ

### Requirement: Plausible prices
Every price SHALL be at least $0.01 with at most two decimals. Between two consecutive points a
price SHALL move by at most 0.5 % (1D), 1 % (1W), 2 % (1M) or 4 % (1Y), and every point SHALL be
within 5 % (1D), 10 % (1W), 20 % (1M) or 50 % (1Y) of the last point's price, apart from the
$0.01 floor.

#### Scenario: Bounds for every stock and range
- **GIVEN** the default universe
- **WHEN** the history of every stock is read with every range
- **THEN** every price is at least 0.01 and has at most two decimals
- **AND** no step between consecutive points exceeds the range's step limit (allowing for
  rounding to cents)
- **AND** every point is within the range's band around the last point's price

#### Scenario: A stock at the price floor
- **GIVEN** a stock whose current price is $0.01
- **WHEN** its history is read with range `1Y`
- **THEN** every price is at least 0.01

### Requirement: Range and symbol are checked
A missing, empty, unknown or repeated `range` SHALL get `400 bad_request`. A symbol that is not
in the universe, whatever its form, SHALL get `404 not_found`. Both hold for any request within
`rest.md`'s request size limit. The symbol SHALL be checked before the range. Range values are
upper-case and exact (`1D`, not `1d`).

#### Scenario: Bad range
- **WHEN** a client asks for the history of `AAPL` with no `range`, with `range=`, `range=1d`,
  `range=2D`, or with `range=1D&range=1W`
- **THEN** each answer has status 400, `code` `bad_request`, a `message` naming `range`, and the
  same fields as `docs/api/examples/rest/error-bad-request.json`

#### Scenario: Unknown symbol
- **WHEN** a client asks for the history of `NOPE`, of `aapl`, or of a symbol of 101 letters,
  each with `range=1D`
- **THEN** each answer has status 404, `code` `not_found`, and the same fields as
  `docs/api/examples/rest/error-not-found.json`

#### Scenario: Unknown symbol and bad range
- **WHEN** a client sends `GET /api/stocks/NOPE/history?range=2D`
- **THEN** the status is 404 with `code` `not_found`

### Requirement: Cache lifetime per range
A history response SHALL carry `Cache-Control: public, max-age=N` with N 60 for 1D, 300 for 1W,
900 for 1M and 3600 for 1Y. Error responses SHALL NOT carry it.

#### Scenario: Headers per range
- **WHEN** a client asks for the history of `AAPL` with each range
- **THEN** 1D has `Cache-Control: public, max-age=60`, 1W `public, max-age=300`, 1M
  `public, max-age=900` and 1Y `public, max-age=3600`

#### Scenario: Errors are not cached
- **WHEN** a client asks for the history of `NOPE` with `range=1D`
- **THEN** the 404 response has no `max-age` in `Cache-Control`

#### Scenario: Cross-origin history
- **GIVEN** `CORS_ORIGIN` is `https://app.example.com`
- **WHEN** a request for the history of `AAPL` and one for `NOPE` both have
  `Origin: https://app.example.com`
- **THEN** both responses have `Access-Control-Allow-Origin: https://app.example.com` and
  `Vary: Origin`

### Requirement: The not-found message names the stock
A history request for a symbol not in the universe SHALL get the message "No stock with the
symbol" followed by the symbol as it was asked for, whatever its form, for any request the server
can read (see the request size limit in `rest.md`), never a message about a missing endpoint.

#### Scenario: Unknown symbol
- **WHEN** a client sends `GET /api/stocks/NOPE/history?range=1D`
- **THEN** the answer is 404 with `code` `not_found` and the message "No stock with the symbol
  NOPE"

#### Scenario: Symbol too long to exist
- **WHEN** a client asks for the history of a symbol of 101 letters `A`, with `range=1D`
- **THEN** the answer is 404 with `code` `not_found`, a message that starts with "No stock with
  the symbol AAAA", and the same fields as `docs/api/examples/rest/error-not-found.json`
- **AND** the message does not mention an endpoint
