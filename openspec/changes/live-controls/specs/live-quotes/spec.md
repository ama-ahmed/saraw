# Spec Delta

## MODIFIED Requirements

### Requirement: Resubscribe after reconnect
After every reconnect the client SHALL send one `config` with its stream settings (see "Stream
settings"), if any differs from the connection's defaults, and one `subscribe` with every symbol
it keeps subscribed (at most 1,000, see "Client subscription limit"), and nothing for symbols
released while disconnected.

#### Scenario: Subscriptions survive a reconnect
- **GIVEN** consumers of `AAPL` and `MSFT`, tick rate set to 30, and a consumer of `TSLA` that
  unmounted while the connection was down
- **WHEN** the client reconnects
- **THEN** it sends `config` with tick rate 30 and `subscribe` with exactly `AAPL` and `MSFT`

#### Scenario: Settings survive a reconnect
- **GIVEN** the client is paused, with rows per tick 50, breadth 5000 and tick rate 60
- **WHEN** the client reconnects
- **THEN** its first message after `hello` is one `config` with tick rate 60, `paused` true,
  `rowsPerTick` 50 and `breadth` 5000

#### Scenario: Reconnect at the limit
- **GIVEN** 1,000 subscribed symbols and 5 waiting symbols, and 2 subscribed symbols whose last
  consumer unmounted while the connection was down
- **WHEN** the client reconnects
- **THEN** it sends exactly one `subscribe`, with 1,000 symbols: the 998 still subscribed and
  the first 2 waiting symbols

### Requirement: Tick rate setting
The client SHALL let the app set the tick rate for its connection from 1 to 60. It is sent at
once when connected and again after every reconnect, in a `config` that also carries the other
stream settings. Values outside the range SHALL be refused without sending anything.

#### Scenario: Set while live
- **GIVEN** a `live` connection
- **WHEN** the app sets the tick rate to 30
- **THEN** one `config` with tick rate 30 is sent

#### Scenario: Invalid value
- **WHEN** the app sets the tick rate to 0 or 61
- **THEN** it is refused and no message is sent

## ADDED Requirements

### Requirement: Stream settings
The client SHALL let the app set pause (true or false), rows per tick (1 to 100) and breadth
(0 to 20,000) for its connection. Each change SHALL be sent at once when live, as one `config`
that always carries the tick rate in effect, so an older server still accepts it. Values out of
range SHALL be refused without sending anything.

#### Scenario: Pause while live
- **GIVEN** a `live` connection at tick rate 10
- **WHEN** the app sets pause to true
- **THEN** one `config` with tick rate 10 and `paused` true is sent

#### Scenario: Several changes at once
- **GIVEN** a `live` connection
- **WHEN** the app sets breadth to 0 and pause to false in the same task
- **THEN** one `config` carrying both is sent

#### Scenario: Set while disconnected
- **GIVEN** the connection is reconnecting
- **WHEN** the app sets rows per tick to 5
- **THEN** nothing is sent until `hello` arrives, and then one `config` with `rowsPerTick` 5

#### Scenario: Refused values
- **WHEN** the app sets rows per tick to 0 or 101, or breadth to -1 or 20,001
- **THEN** it is refused and no message is sent

#### Scenario: Before the first tick rate is known
- **GIVEN** the app has not set a tick rate and no `hello` has arrived
- **WHEN** the app sets rows per tick to 20
- **THEN** the `config` sent after `hello` carries the tick rate from that `hello`

### Requirement: Latest breadth
The client SHALL validate each `breadth` message and keep the latest one. Readers SHALL be
notified when it changes, without re-rendering anything that shows a quote. It SHALL be kept
across a disconnect and cleared when breadth is set to 0. A `breadth` message whose `count` is
not the breadth last set SHALL be ignored.

#### Scenario: Breadth arrives
- **WHEN** a `breadth` message with `count` 1000, `advancing` 520, `declining` 410 and
  `unchanged` 70 arrives
- **THEN** the latest breadth reads those values and its readers are notified
- **AND** no component that shows a quote re-renders because of it

#### Scenario: Invalid breadth
- **WHEN** a `breadth` message with `advancing` set to `"520"` arrives
- **THEN** it is dropped and counted as invalid, and the latest breadth is unchanged

#### Scenario: Kept across a disconnect
- **GIVEN** a latest breadth
- **WHEN** the connection drops
- **THEN** the latest breadth still reads the same values

#### Scenario: Late breadth after turning it off
- **GIVEN** a latest breadth with `count` 1000
- **WHEN** the app sets breadth to 0 and then a `breadth` message with `count` 1000, already on
  its way, arrives
- **THEN** the latest breadth stays cleared and no reader is notified
