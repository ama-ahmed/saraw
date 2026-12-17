# Spec Delta

## MODIFIED Requirements

### Requirement: REST errors use the documented shape
REST error responses under `/api` SHALL be JSON objects with a string `code` and a string
`message`: `not_found` (404) for a path that does not exist or names a thing that does not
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

## ADDED Requirements

### Requirement: REST errors follow one order and name their cause
The server SHALL check a request under `/api` in this order: the path can be decoded, an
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
