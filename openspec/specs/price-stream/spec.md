# price-stream Specification

## Purpose

Delivers live simulated prices from the server to clients over one WebSocket per browser tab,
per symbol and at a rate each connection chooses, exactly as documented in
`docs/api/socket.md`.

## Requirements

### Requirement: Versioned connect
A client SHALL connect to the documented socket address with its protocol version in the
address. Only the exact text of a supported version (`1`) SHALL be accepted; any other text,
including a leading zero, is unsupported. For a supported version the server SHALL send `hello`
as the first message, with the version accepted for that connection, the default tick rate and
the heartbeat interval.

#### Scenario: Supported version
- **WHEN** a client connects with version 1
- **THEN** the first message it receives is `hello` with version 1, the documented default tick
  rate and the documented heartbeat interval in milliseconds

#### Scenario: Unsupported version
- **WHEN** a client connects with version 99
- **THEN** it receives one `error` with code `unsupported_version` and no other message
- **AND** the server closes the socket with the documented close code

#### Scenario: Version with a leading zero
- **WHEN** a client connects with `v=01`
- **THEN** it receives one `error` with code `unsupported_version` and no `hello`
- **AND** the server closes the socket with the documented close code

#### Scenario: Missing version
- **WHEN** a client connects without a version
- **THEN** it receives an `error` with code `unsupported_version` and the socket is closed

### Requirement: Subscribe by symbol with a snapshot
A `subscribe` message SHALL add its symbols to the connection's subscriptions. The server SHALL
answer every valid `subscribe` with exactly one `snapshot` holding the current quote of each
known requested symbol, before any `quotes` message that contains those symbols.

#### Scenario: Snapshot on subscribe
- **GIVEN** a connected client
- **WHEN** it sends `subscribe` with `AAPL` and `MSFT`
- **THEN** it receives one `snapshot` with exactly one quote for `AAPL` and one for `MSFT`
- **AND** no `quotes` message containing `AAPL` or `MSFT` arrives before that snapshot

#### Scenario: Subscribing again
- **GIVEN** a client subscribed to `AAPL`
- **WHEN** it sends `subscribe` with `AAPL` again
- **THEN** it receives a `snapshot` with the current quote of `AAPL`
- **AND** later `quotes` messages still contain `AAPL` at most once each

#### Scenario: Unknown symbol
- **GIVEN** a connected client
- **WHEN** it sends `subscribe` with `AAPL` and `NOPE`
- **THEN** it receives a `snapshot` with `AAPL` only
- **AND** right after that snapshot, an `error` with code `unknown_symbol` whose `symbols` is
  exactly `NOPE`
- **AND** the connection stays open

#### Scenario: Too many symbols
- **GIVEN** a connected client
- **WHEN** a `subscribe` would take the connection above the documented subscription limit
- **THEN** it receives an `error` with code `too_many_symbols` and no `snapshot` for that message
- **AND** none of that message's symbols are added, and the connection stays open

### Requirement: Unsubscribe by symbol
An `unsubscribe` message SHALL remove its symbols from the connection's subscriptions.
Unsubscribing a symbol that is not subscribed SHALL be ignored without an error.

#### Scenario: No quotes after unsubscribe
- **GIVEN** a client subscribed to `AAPL` and `MSFT`
- **WHEN** it sends `unsubscribe` with `AAPL`
- **THEN** no later `quotes` message contains `AAPL`
- **AND** later `quotes` messages can still contain `MSFT`

#### Scenario: Unsubscribe something not subscribed
- **WHEN** a client sends `unsubscribe` with `TSLA`, which it never subscribed to
- **THEN** it receives no `error` and the connection stays open

### Requirement: Batched quotes with only the latest value
The server SHALL send a `quotes` message at most `tickRate` times per second per connection.
Each message SHALL contain only subscribed symbols whose price changed since they were last
sent, each symbol at most once, with its latest value. When nothing changed, no message is sent.

#### Scenario: Rate limit per connection
- **GIVEN** a client with tick rate 10, subscribed to 20 symbols
- **WHEN** 2 seconds pass
- **THEN** it receives at most 21 `quotes` messages

#### Scenario: Latest value only
- **GIVEN** a client subscribed to `AAPL`
- **WHEN** the price of `AAPL` changes three times between two batches
- **THEN** the next `quotes` message contains `AAPL` once, with the latest price

#### Scenario: Nothing changed
- **GIVEN** a client whose subscribed symbols did not change since the last batch
- **WHEN** the next batch is due
- **THEN** no `quotes` message is sent

### Requirement: Sequence numbers
`seq` SHALL start at 1 for the first `quotes` message on a connection and increase by exactly 1
with each following `quotes` message on that connection.

#### Scenario: Consecutive batches
- **GIVEN** a client receiving `quotes` messages
- **WHEN** it receives two in a row
- **THEN** the second has a `seq` exactly one higher than the first

#### Scenario: New connection
- **WHEN** a client reconnects on a new socket
- **THEN** the first `quotes` message on it has `seq` 1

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

### Requirement: Heartbeat
The server SHALL send a `heartbeat` with its current time at the interval announced in
`hello`, whether or not the connection has subscriptions.

#### Scenario: Heartbeats without subscriptions
- **GIVEN** a client connected with no subscriptions
- **WHEN** two heartbeat intervals and a margin pass
- **THEN** it has received at least two `heartbeat` messages

### Requirement: Bad client messages get an error and keep the connection
The server SHALL validate every client message. A message it cannot use SHALL be answered with
an `error` carrying the documented code, and the connection SHALL stay open. Unknown extra
fields in an otherwise valid message SHALL be ignored. The only exception is a message above
the documented size limit: the server SHALL close that connection with close code 1009
instead of buffering it.

#### Scenario: Not JSON
- **WHEN** a client sends `hello there`
- **THEN** it receives an `error` with code `invalid_json`
- **AND** a valid `subscribe` sent afterwards is answered with a `snapshot`

#### Scenario: Wrong shape
- **WHEN** a client sends `{"type":"subscribe","symbols":"AAPL"}`
- **THEN** it receives an `error` with code `invalid_message` and the connection stays open

#### Scenario: Unknown type
- **WHEN** a client sends `{"type":"order","symbol":"AAPL"}`
- **THEN** it receives an `error` with code `unknown_type` and the connection stays open

#### Scenario: Extra field
- **WHEN** a client sends `subscribe` with `AAPL` and an extra field `"source":"list"`
- **THEN** it receives a `snapshot` with `AAPL` and no `error`

#### Scenario: Message too large
- **WHEN** a client sends a text message larger than 64 KB
- **THEN** the server closes the connection with close code 1009 and sends no `error`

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

### Requirement: Day fields in quotes
Every quote in `snapshot` and `quotes` SHALL carry `low` and `high`, the stock's lowest and
highest price since the server started (the reference price included), and `volume`, the shares
traded since the server started. A quote in a `snapshot` SHALL also carry `spark`: 32 prices
over the day, oldest first, the last one equal to the quote's `price`.

#### Scenario: Fields present
- **WHEN** a client subscribes to `AAPL`
- **THEN** the snapshot's quote has `low` ≤ `price` ≤ `high`, a whole `volume` of 0 or more,
  and a `spark` of 32 prices whose last one equals `price`

#### Scenario: Volume never goes down
- **GIVEN** a client subscribed to `NVDA` for 5 seconds
- **WHEN** it compares the `volume` of consecutive `NVDA` quotes
- **THEN** each is at least the one before

#### Scenario: Low and high follow the price
- **GIVEN** quotes of one symbol over 10 seconds
- **THEN** each quote's `low` is at most every earlier `price` and its `high` at least every
  earlier `price`

### Requirement: Market summary
A connection whose `config` sets `summary` to N from 1 to 20,000 SHALL receive a `summary`
message within 1 second and then about once per second, over the first N stocks of the
universe: per sector the count, advancing, declining and average change % (sorted by average
change, high to low); up to 3 top gainers and losers by change %; up to 5 most active by volume
with their average volume. `summary` 0 SHALL stop them, and none SHALL be sent while paused.

#### Scenario: Summary on
- **WHEN** a client sends `config` with tick rate 10 and `summary` 151
- **THEN** within 1 second it receives a `summary` with `count` 151 whose sectors' counts add
  up to 151
- **AND** during the next 3 seconds it receives 2 to 4 more

#### Scenario: Matches the prices
- **GIVEN** a `summary` with `count` 151
- **WHEN** compared with a `snapshot` of the same 151 stocks from the same simulator step
- **THEN** each sector's advancing and declining counts and average change % match the quotes,
  and the first gainer has the highest `changePercent`

#### Scenario: Off and paused
- **GIVEN** a client receiving `summary` messages
- **WHEN** it sends `config` with tick rate 10 and `summary` 0, or with `paused` true
- **THEN** after that `config` is handled, no `summary` arrives

#### Scenario: Unusable value
- **WHEN** a client sends `config` with tick rate 10 and `summary` 20001
- **THEN** it receives `invalid_message` and no setting changes

### Requirement: Rank by volume
`rankBy` SHALL also accept `"volume"`: the `rank` then orders the stocks by `volume`, low to
high, ties in symbol order.

#### Scenario: Volume rank
- **WHEN** a client sends `config` with tick rate 10, `rankBy` `"volume"` and `rankCount` 151
- **THEN** within 1 second it receives a `rank` with `by` `"volume"` whose symbols are in
  non-decreasing order of the `volume` their quotes carry in the same simulator step
