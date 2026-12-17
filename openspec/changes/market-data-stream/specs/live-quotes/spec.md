# Spec Delta

## Purpose

Keeps live prices in the web app correct and cheap to render: one shared connection per tab
that recovers on its own, validation of everything it receives, and per-symbol subscriptions
that re-render only what changed.

## ADDED Requirements

### Requirement: One shared connection with a visible state
The web app SHALL open at most one price socket per tab, shared by everything that shows
prices, and SHALL expose its state as one of `connecting`, `live`, `reconnecting` or `offline`.
The state becomes `live` when the server's `hello` arrives.

#### Scenario: First connect
- **WHEN** the app starts and the server is reachable
- **THEN** the state is `connecting` until `hello` arrives, then `live`

#### Scenario: Many consumers, one socket
- **GIVEN** 50 components that each show a price
- **WHEN** they are all mounted
- **THEN** exactly one socket is open

#### Scenario: Reading the state
- **GIVEN** a component that reads the connection state
- **WHEN** the state changes from `live` to `reconnecting`
- **THEN** that component re-renders with `reconnecting`
- **AND** components that read only quotes do not re-render because of it

### Requirement: Socket address
The socket address SHALL be the server address with the documented socket path and the web
app's protocol version. The server address is `VITE_API_URL` when set, otherwise the page's
own origin (the dev server proxies the socket path to the server).

#### Scenario: Same origin
- **GIVEN** `VITE_API_URL` is empty and the page is `http://localhost:5173/`
- **WHEN** the socket connects
- **THEN** it uses `ws://localhost:5173` with the documented path and version 1

#### Scenario: Separate server
- **GIVEN** `VITE_API_URL` is `https://api.example.com`
- **WHEN** the socket connects
- **THEN** it uses `wss://api.example.com` with the documented path and version 1

### Requirement: Reconnect with backoff and jitter
When the connection is lost or cannot be opened, the state SHALL become `reconnecting` and the
client SHALL retry after delays that double from 0.5 s up to a cap of 15 s, each randomized
within a documented range. A connection that reaches `live` SHALL reset the delay.

#### Scenario: Server unreachable
- **GIVEN** the server refuses connections
- **WHEN** six attempts fail in a row
- **THEN** each delay lies within its documented range for 0.5 s, 1 s, 2 s, 4 s, 8 s and 15 s
- **AND** no delay is longer than 15 s

#### Scenario: Delay resets after success
- **GIVEN** three failed attempts followed by a connection that reached `live`
- **WHEN** that connection drops
- **THEN** the next attempt is scheduled within the range for 0.5 s

### Requirement: Dead connection detection
While connected, the client SHALL treat a silence of more than 2.5 heartbeat intervals (as
announced in `hello`) as a dead connection: close it and reconnect. Any message counts as a
sign of life.

#### Scenario: Heartbeats stop
- **GIVEN** a `live` connection with a 5,000 ms heartbeat interval
- **WHEN** no message arrives for 12.5 s
- **THEN** the client closes that socket and the state becomes `reconnecting`

#### Scenario: Heartbeats keep coming
- **GIVEN** a `live` connection
- **WHEN** a heartbeat arrives every interval for one minute
- **THEN** the client never closes the socket

### Requirement: Resubscribe after reconnect
After every reconnect the client SHALL send the tick rate it was asked to use (if not the
default) and one subscription for every symbol that currently has at least one consumer, and
nothing for symbols released while disconnected.

#### Scenario: Subscriptions survive a reconnect
- **GIVEN** consumers of `AAPL` and `MSFT`, tick rate set to 30, and a consumer of `TSLA` that
  unmounted while the connection was down
- **WHEN** the client reconnects
- **THEN** it sends `config` with tick rate 30 and `subscribe` with exactly `AAPL` and `MSFT`

### Requirement: Offline
When the browser reports it is offline, the state SHALL become `offline` and no attempts SHALL
be made until the browser is online again; then the client SHALL reconnect at once. When the
server rejects the protocol version, the state SHALL become `offline` and the client SHALL NOT
retry.

#### Scenario: Browser goes offline and back
- **GIVEN** a `live` connection
- **WHEN** the browser fires `offline`
- **THEN** the state is `offline` and no connection attempt is made while offline
- **WHEN** the browser fires `online`
- **THEN** a connection attempt starts immediately

#### Scenario: Version rejected
- **WHEN** the server answers with an `error` with code `unsupported_version` and closes
- **THEN** the state is `offline` and no further attempt is made

### Requirement: Last prices are kept on disconnect
Quotes already received SHALL stay readable while the connection is down; they are replaced
only by newer quotes.

#### Scenario: Disconnect keeps prices
- **GIVEN** a component showing the quote of `AAPL`
- **WHEN** the connection drops
- **THEN** the component still shows the last quote of `AAPL`

### Requirement: Validation at the boundary
Every message from the server SHALL be parsed and validated against the web app's own schemas
before use. Invalid messages and messages of an unknown type SHALL be dropped and counted, and
SHALL NOT reach the quote store or throw. Unknown fields SHALL be ignored. One invalid quote in
a batch SHALL be dropped on its own; the valid quotes in that batch are applied.

#### Scenario: Contract examples decode
- **WHEN** each example in `docs/api/examples/socket/server/` is decoded
- **THEN** it decodes to the message it shows

#### Scenario: Not JSON
- **WHEN** the socket receives `not json`
- **THEN** the message is dropped, the invalid counter goes up by one and no quote changes

#### Scenario: Unknown type
- **WHEN** the socket receives `{"type":"news","headline":"..."}`
- **THEN** it is dropped without an error and the unknown-type counter goes up by one

#### Scenario: Unknown field
- **WHEN** a `heartbeat` arrives with an extra field `"region":"eu"`
- **THEN** it is accepted as a heartbeat

#### Scenario: One bad quote in a batch
- **WHEN** a `quotes` message holds a valid quote for `AAPL` and a quote for `MSFT` whose price
  is the string `"412.10"`
- **THEN** the `AAPL` quote is applied, the `MSFT` quote is dropped and counted, and the stored
  `MSFT` quote is unchanged

### Requirement: Reference-counted subscriptions
Consumers SHALL subscribe per symbol. The client SHALL send `subscribe` only when a symbol gets
its first consumer and `unsubscribe` only when it loses its last one. Changes made in the same
task SHALL be sent together in as few messages as possible.

#### Scenario: Two consumers of one symbol
- **GIVEN** two consumers of `AAPL`
- **WHEN** the first unmounts
- **THEN** no `unsubscribe` is sent
- **WHEN** the second unmounts
- **THEN** one `unsubscribe` with `AAPL` is sent

#### Scenario: Many consumers mount at once
- **GIVEN** a `live` connection
- **WHEN** 100 consumers of 100 different symbols mount in the same task
- **THEN** one `subscribe` message with all 100 symbols is sent

#### Scenario: Mount and unmount in the same task
- **WHEN** a consumer of `AAPL` mounts and unmounts in the same task, with no other consumer
- **THEN** no message is sent

### Requirement: Updates once per frame, only for what changed
Received quotes SHALL be applied at most once per animation frame. A consumer of a symbol SHALL
be notified only when that symbol's quote changed, and at most once per frame. A quote older
than the stored one SHALL be ignored.

#### Scenario: Several quotes before a frame
- **GIVEN** a consumer of `AAPL`
- **WHEN** three quotes for `AAPL` arrive before the next frame
- **THEN** the consumer is notified once, with the last of them

#### Scenario: Other symbols do not re-render
- **GIVEN** consumers of `AAPL` and `MSFT`
- **WHEN** a batch contains only `MSFT`
- **THEN** the `AAPL` consumer is not re-rendered

#### Scenario: Older quote
- **GIVEN** a stored `AAPL` quote with time T
- **WHEN** a quote for `AAPL` with a time before T arrives
- **THEN** the stored quote is unchanged

### Requirement: Tick rate setting
The client SHALL let the app set the tick rate for its connection from 1 to 60. It is sent at
once when connected and again after every reconnect. Values outside the range SHALL be refused
without sending anything.

#### Scenario: Set while live
- **GIVEN** a `live` connection
- **WHEN** the app sets the tick rate to 30
- **THEN** one `config` with tick rate 30 is sent

#### Scenario: Invalid value
- **WHEN** the app sets the tick rate to 0 or 61
- **THEN** it is refused and no message is sent
