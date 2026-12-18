# Spec Delta

## MODIFIED Requirements

### Requirement: Per-connection tick rate
A `config` message SHALL set the tick rate for its own connection only. The tick rate SHALL be
an integer from 1 to 60 and SHALL be present in every `config`; any other value SHALL be refused
with an `error` and leave the rate unchanged.

#### Scenario: Faster rate on one connection
- **GIVEN** clients A and B, both subscribed to 20 symbols with the default tick rate
- **WHEN** A sends `config` with tick rate 60
- **THEN** A receives more than 20 `quotes` messages per second
- **AND** B still receives at most the default tick rate plus one per second

#### Scenario: Tick rate out of range
- **WHEN** a client sends `config` with tick rate 0, 61 or 2.5
- **THEN** it receives an `error` with code `invalid_message`
- **AND** its tick rate is unchanged and the connection stays open

#### Scenario: Tick rate missing
- **WHEN** a client sends `{"type":"config","paused":true}`
- **THEN** it receives an `error` with code `invalid_message`
- **AND** the connection is not paused and stays open

### Requirement: Slow clients do not build a backlog
When a connection's unsent data is above the documented threshold, the server SHALL skip its
batches instead of queueing them. When the connection catches up, the next batch SHALL carry
the latest value of every subscribed symbol that changed in the meantime, among the symbols that
batch considers (all of them at rows per tick 100).

#### Scenario: Skipped while behind, caught up after
- **GIVEN** a connection at rows per tick 100 whose unsent data is above the threshold
- **WHEN** two batches are due
- **THEN** no `quotes` message is queued for it
- **WHEN** its unsent data drops below the threshold and the next batch is due
- **THEN** it receives one `quotes` message with the latest value of each symbol that changed

### Requirement: Connection state is released
Subscriptions, tick rate, pause, rows per tick, breadth and timers SHALL live only as long as
their connection. The server SHALL detect a client that stops answering its pings and close
that connection.

#### Scenario: Client disconnects
- **GIVEN** a client with subscriptions and breadth on
- **WHEN** it closes the socket
- **THEN** the server no longer does any work for that connection

#### Scenario: Silent client
- **GIVEN** a connection that does not answer the server's ping
- **WHEN** the next ping is due
- **THEN** the server closes that connection and releases its state

#### Scenario: New connection starts from the defaults
- **GIVEN** a client that was paused with rows per tick 5 and breadth 1000
- **WHEN** it reconnects on a new socket and subscribes to 20 symbols
- **THEN** it receives `quotes` messages without sending any `config`, with up to 20 quotes
  each, and no `breadth` message

### Requirement: Messages follow the written contract
Every message the server sends SHALL have exactly the fields and types documented in
`docs/api/socket.md`, and every documented client message SHALL be accepted.

#### Scenario: Server output matches the examples
- **WHEN** the server sends `hello`, `snapshot`, `quotes`, `heartbeat`, `breadth` and `error`
- **THEN** each has the same fields with the same types as its example in
  `docs/api/examples/socket/server/`

#### Scenario: Client examples are accepted
- **WHEN** each example in `docs/api/examples/socket/client/` is sent to the server
- **THEN** none is answered with an `error`

## ADDED Requirements

### Requirement: Config settings are applied together
The server SHALL accept optional `paused`, `rowsPerTick` and `breadth` in a `config`, next to
`tickRate`. It SHALL apply every setting of a valid `config` at once, keep the settings it leaves out unchanged, and
refuse a `config` with any unusable setting with `invalid_message`, applying none of it.

#### Scenario: Only tick rate
- **GIVEN** a connection paused with rows per tick 5
- **WHEN** it sends `{"type":"config","tickRate":30}`
- **THEN** it stays paused with rows per tick 5, at tick rate 30

#### Scenario: One bad setting
- **GIVEN** a connection at tick rate 10, not paused
- **WHEN** it sends `config` with tick rate 60 and `paused` set to `"yes"`
- **THEN** it receives an `error` with code `invalid_message`
- **AND** its tick rate is still 10 and it is not paused

#### Scenario: Unusable values
- **WHEN** a client sends `config` with tick rate 10 and `rowsPerTick` 0, 101, 2.5 or `"20"`,
  or `breadth` -1, 20001 or 1.5
- **THEN** each is answered with an `error` with code `invalid_message` and the connection
  stays open

### Requirement: Pause
While a connection is paused, the server SHALL send it no `quotes` and no `breadth` messages. It
SHALL still answer `subscribe` with a `snapshot` and send heartbeats and errors. After a resume,
the next batches SHALL bring the changed symbols up to date as usual, and `seq` SHALL continue
from the last `quotes` message sent.

#### Scenario: Paused
- **GIVEN** a client subscribed to 20 symbols at tick rate 60
- **WHEN** it sends `config` with `paused` true
- **THEN** after the server has handled that `config`, it receives no `quotes` and no `breadth`
  message for 2 seconds, and at least one `heartbeat` if a heartbeat interval passed

#### Scenario: Subscribe while paused
- **GIVEN** a paused client
- **WHEN** it subscribes to `AAPL`
- **THEN** it receives a `snapshot` with the current quote of `AAPL`

#### Scenario: Resume
- **GIVEN** a client whose last `quotes` message had `seq` 41 before it paused
- **WHEN** it sends `config` with `paused` false
- **THEN** its next `quotes` message has `seq` 42 and carries current prices

### Requirement: Rows per tick
`rowsPerTick` SHALL set, as a percentage from 1 to 100, how many of the connection's subscribed
symbols each batch considers: the percentage of the subscribed count, rounded up. Each batch
SHALL send the considered symbols whose price changed since last sent. The default is 100.

#### Scenario: Default sends every changed symbol
- **GIVEN** a client subscribed to 20 symbols that never sent `rowsPerTick`
- **WHEN** the price of all 20 changes between two batches
- **THEN** the next `quotes` message has 20 quotes

#### Scenario: 5 % of 20 symbols
- **GIVEN** a client subscribed to 20 symbols with `rowsPerTick` 5 at tick rate 60
- **WHEN** 5 seconds pass
- **THEN** no `quotes` message has more than 1 quote
- **AND** every one of the 20 symbols appeared in at least one of them

#### Scenario: 50 % of 40 symbols
- **GIVEN** a client subscribed to 40 symbols priced $50 or more, with `rowsPerTick` 50 at tick
  rate 60
- **WHEN** 3 seconds pass
- **THEN** no `quotes` message has more than 20 quotes
- **AND** the messages carry on average at least 12 quotes each (30 % of the subscribed symbols)

#### Scenario: One symbol
- **GIVEN** a client subscribed only to `AAPL` with `rowsPerTick` 5
- **WHEN** the price of `AAPL` changes before a batch
- **THEN** that batch sends `AAPL`

### Requirement: Breadth summary
A connection whose `config` sets `breadth` to N from 1 to 20,000 SHALL receive a `breadth`
message within 1 second and then about once per second, counting how many of the first N stocks
of the universe are above, below and at their reference price. `breadth` 0 SHALL stop them.

#### Scenario: Breadth on
- **WHEN** a client sends `config` with tick rate 10 and `breadth` 1000
- **THEN** within 1 second it receives a `breadth` message with `count` 1000
- **AND** its `advancing`, `declining` and `unchanged` are whole numbers that add up to 1,000
- **AND** during the next 3 seconds it receives 2 to 4 more

#### Scenario: Counts match the prices
- **GIVEN** a client that received a `breadth` message with `count` 151
- **WHEN** it compares with a `snapshot` of the first 151 stocks taken in the same simulator step
- **THEN** `advancing` equals the number of quotes with `change` above 0 and `declining` the
  number with `change` below 0

#### Scenario: Breadth off
- **GIVEN** a client receiving `breadth` messages
- **WHEN** it sends `config` with tick rate 10 and `breadth` 0
- **THEN** after that `config` is handled, no `breadth` message arrives

#### Scenario: Not asked for
- **WHEN** a client never sends `breadth`
- **THEN** it never receives a `breadth` message
