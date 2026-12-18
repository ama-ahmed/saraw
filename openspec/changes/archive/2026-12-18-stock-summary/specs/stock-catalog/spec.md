## ADDED Requirements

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
