# Spec Delta

## ADDED Requirements

### Requirement: Reading a quote without subscribing
A consumer SHALL be able to read and follow a symbol's stored quote without counting as a
consumer for subscriptions: it is notified like any other consumer of that symbol, but it never
causes a `subscribe` or `unsubscribe` to be sent.

#### Scenario: Reader alone
- **GIVEN** a `live` connection with nothing subscribed and a stored quote for `AAPL`
- **WHEN** a read-only consumer of `AAPL` mounts
- **THEN** it shows the stored `AAPL` quote
- **AND** no message is sent

#### Scenario: Reader next to a subscriber
- **GIVEN** a read-only consumer and a subscribing consumer of `AAPL`
- **WHEN** a quote for `AAPL` arrives
- **THEN** both are notified once in the next frame
- **WHEN** the subscribing consumer unmounts
- **THEN** one `unsubscribe` with `AAPL` is sent, and the read-only consumer keeps the last quote

### Requirement: Activity counters
The client SHALL count every message received on the socket, valid or not, and every symbol
whose consumers were notified of a new quote (once per symbol per frame, whatever the number of
consumers). The counts SHALL be readable at any time without re-rendering anything.

#### Scenario: Messages counted
- **GIVEN** the message counter reads N
- **WHEN** a `heartbeat`, a `quotes` message and the text `not json` arrive
- **THEN** the message counter reads N + 3

#### Scenario: Updates counted per symbol
- **GIVEN** two consumers of `AAPL`, one of `MSFT`, none of `TSLA`, and the update counter reads N
- **WHEN** one frame applies new quotes for `AAPL`, `MSFT` and `TSLA`
- **THEN** the update counter reads N + 2

#### Scenario: Reading does not render
- **GIVEN** components that show quotes
- **WHEN** the counters are read
- **THEN** no component re-renders

### Requirement: Tick rate in effect
The client SHALL expose the tick rate in effect for its connection: the rate the app set, or
else the default from the latest `hello`, or else none. Readers SHALL be notified when it
changes.

#### Scenario: Before the first hello
- **GIVEN** the app has not set a tick rate
- **WHEN** no `hello` has arrived yet
- **THEN** there is no tick rate in effect

#### Scenario: Server default
- **WHEN** a `hello` with tick rate 10 arrives and the app has not set one
- **THEN** the tick rate in effect is 10 and its readers are notified

#### Scenario: Set by the app
- **GIVEN** the tick rate in effect is 10
- **WHEN** the app sets the tick rate to 60
- **THEN** the tick rate in effect is 60 and its readers are notified
- **AND** after a reconnect whose `hello` says 10, it is still 60

#### Scenario: Refused value
- **GIVEN** the tick rate in effect is 10
- **WHEN** the app sets the tick rate to 0
- **THEN** the tick rate in effect stays 10 and no reader is notified

### Requirement: Why the connection is offline
While the state is `offline`, the client SHALL expose why: the browser reports it is offline,
or the server refused the protocol version. Readers SHALL be notified when the reason changes.

#### Scenario: Browser offline
- **GIVEN** a `live` connection
- **WHEN** the browser fires `offline`
- **THEN** the state is `offline` with the reason "browser offline"

#### Scenario: Version refused
- **WHEN** the server answers with an `error` with code `unsupported_version` and closes
- **THEN** the state is `offline` with the reason "version refused"
- **AND** it stays so when the browser fires `online`

#### Scenario: No reason while connected
- **GIVEN** the state was `offline` because the browser was offline
- **WHEN** the browser fires `online` and the connection becomes `live`
- **THEN** there is no offline reason
