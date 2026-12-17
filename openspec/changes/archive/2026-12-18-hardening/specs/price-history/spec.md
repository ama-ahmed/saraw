# Spec Delta

## ADDED Requirements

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

## MODIFIED Requirements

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
