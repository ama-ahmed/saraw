# Spec Delta

## ADDED Requirements

### Requirement: Rank of the stocks
A connection whose `config` sets `rankCount` to N from 1 to 20,000 SHALL receive a `rank`
message within 1 second and then about once per second: the symbols of the first N stocks of
the universe in ascending order of `rankBy` (`price`, `change` or `changePercent`, default
`price`), ties in symbol order. `rankCount` 0 SHALL stop them. None SHALL be sent while the
connection is paused. `rankBy` and `rankCount` SHALL be checked with the other `config` fields,
all or nothing.

#### Scenario: Rank on
- **WHEN** a client sends `config` with tick rate 10, `rankBy` `"price"` and `rankCount` 151
- **THEN** within 1 second it receives a `rank` with `by` `"price"`, `count` 151 and 151
  different symbols, each a stock of `GET /api/stocks?count=151`
- **AND** during the next 3 seconds it receives 2 to 4 more

#### Scenario: Order matches the prices
- **GIVEN** a client that received a `rank` with `by` `"changePercent"` and `count` 151
- **WHEN** it compares with a `snapshot` of the same 151 stocks taken in the same simulator step
- **THEN** each symbol's `changePercent` is at most the next symbol's, and two symbols with the
  same `changePercent` are in symbol order

#### Scenario: Changing the key
- **GIVEN** a client receiving `rank` messages by `price`
- **WHEN** it sends `config` with tick rate 10 and `rankBy` `"change"`
- **THEN** within 1 second it receives a `rank` with `by` `"change"`, and every `rank` after it
  has `by` `"change"`

#### Scenario: Rank off
- **GIVEN** a client receiving `rank` messages
- **WHEN** it sends `config` with tick rate 10 and `rankCount` 0
- **THEN** after that `config` is handled, no `rank` message arrives

#### Scenario: Paused
- **GIVEN** a client receiving `rank` messages
- **WHEN** it sends `config` with tick rate 10 and `paused` true
- **THEN** after that `config` is handled, no `rank` message arrives
- **WHEN** it sends `config` with tick rate 10 and `paused` false
- **THEN** within 1 second a `rank` arrives

#### Scenario: Unusable rank settings
- **WHEN** a client sends `config` with tick rate 30 and `rankBy` `"volume"`, or `rankCount`
  20001, -1, 1.5, `"151"` or `null`
- **THEN** it receives an `error` with code `invalid_message`, and no setting changes, the tick
  rate included

#### Scenario: Not asked for
- **WHEN** a client never sends `rankCount`
- **THEN** it never receives a `rank` message
