# Spec Delta

## ADDED Requirements

### Requirement: Rank settings
The client SHALL let the app set `rankBy` (`price`, `change` or `changePercent`) and `rankCount`
(0 to 20,000) for its connection, sent with the other stream settings in one `config` that
carries every setting, and re-sent after a reconnect. Values out of range SHALL be refused
without sending anything.

#### Scenario: Turn ranking on while live
- **GIVEN** a `live` connection at tick rate 10
- **WHEN** the app sets `rankBy` `change` and `rankCount` 1000 in the same task
- **THEN** one `config` with tick rate 10, `rankBy` `"change"` and `rankCount` 1000 is sent

#### Scenario: Refused rank values
- **WHEN** the app sets `rankCount` to -1 or 20,001, or `rankBy` to `volume`
- **THEN** it is refused and no message is sent

#### Scenario: After a reconnect
- **GIVEN** ranking set to `price` over 151 stocks and the connection reconnecting
- **WHEN** `hello` arrives
- **THEN** a `config` with `rankBy` `"price"` and `rankCount` 151 is sent

### Requirement: Latest rank
The client SHALL validate each `rank` message and keep the latest one. Readers SHALL be notified
when it changes, without re-rendering anything that shows a quote. It SHALL be kept across a
disconnect and cleared when `rankCount` is set to 0. A `rank` whose `by` or `count` is not what
was last set SHALL be ignored.

#### Scenario: Rank arrives
- **WHEN** a `rank` with `by` `"price"`, `count` 3 and symbols `F`, `T`, `AAPL` arrives after the
  app set ranking to `price` over 3 stocks
- **THEN** the latest rank reads those symbols in that order and its readers are notified
- **AND** no component that shows a quote re-renders because of it

#### Scenario: Invalid rank
- **WHEN** a `rank` whose `symbols` holds `42` arrives
- **THEN** it is dropped and counted as invalid, and the latest rank is unchanged

#### Scenario: Late rank for another key
- **GIVEN** the app set ranking to `price` and then to `change`
- **WHEN** a `rank` with `by` `"price"`, already on its way, arrives
- **THEN** it is ignored and no reader is notified
