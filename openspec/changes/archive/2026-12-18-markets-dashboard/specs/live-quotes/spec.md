# Spec Delta

## ADDED Requirements

### Requirement: Day fields and sparkline in the quote store
The client SHALL validate and keep `low`, `high` and `volume` with each quote, and the `spark`
of a snapshot quote, keeping the last `spark` of a symbol when later quotes carry none. A quote
without these fields (an older server) SHALL still be accepted.

#### Scenario: Snapshot with spark
- **WHEN** a `snapshot` quote for `AAPL` with a 32-point `spark` arrives
- **THEN** the store holds the quote and its `spark`

#### Scenario: Later quote keeps the spark
- **GIVEN** the store holds `AAPL` with a `spark`
- **WHEN** a `quotes` message brings a new `AAPL` price
- **THEN** the store still holds the `spark` and the new price

#### Scenario: Older server
- **WHEN** a quote with only `symbol`, `price`, `change`, `changePercent` and `ts` arrives
- **THEN** it is accepted and its day fields read as missing

### Requirement: Latest summary
The client SHALL let the app set `summary` (0 to 20,000) with the other stream settings, and
SHALL validate each `summary` message and keep the latest one, cleared at 0 and kept across a
disconnect. A `summary` whose `count` is not the value last set SHALL be ignored. Readers SHALL
be notified without re-rendering anything that shows a quote.

#### Scenario: Summary arrives
- **GIVEN** the app set `summary` to 151
- **WHEN** a valid `summary` with `count` 151 arrives
- **THEN** the latest summary reads it and its readers are notified

#### Scenario: Wrong count
- **GIVEN** the app set `summary` to 1000
- **WHEN** a `summary` with `count` 151, already on its way, arrives
- **THEN** it is ignored
