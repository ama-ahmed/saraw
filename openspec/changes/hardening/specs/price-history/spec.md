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
