# live-quotes Specification

## Purpose

Keeps live prices in the web app correct and cheap to render: one shared connection per tab
that recovers on its own, validation of everything it receives, and per-symbol subscriptions
that re-render only what changed.

## Requirements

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
Quotes already received SHALL stay readable while the connection is down. After a reconnect,
the `snapshot` SHALL replace the stored quote of each of its symbols, whatever its time,
because times from different server runs cannot be compared.

#### Scenario: Disconnect keeps prices
- **GIVEN** a component showing the quote of `AAPL`
- **WHEN** the connection drops
- **THEN** the component still shows the last quote of `AAPL`

#### Scenario: Snapshot after a server restart replaces an older-looking quote
- **GIVEN** a stored `AAPL` quote with time T, received before a server restart
- **WHEN** after reconnecting, a `snapshot` arrives with an `AAPL` quote whose time is before T
- **THEN** the stored `AAPL` quote is the snapshot's
- **AND** later `quotes` for `AAPL` with a time at or after the snapshot's are applied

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
Consumers SHALL subscribe per symbol. The client SHALL send `subscribe` for a symbol only when
it gets its first consumer (or, if it had to wait, when it gets a place under the client
subscription limit) and `unsubscribe` only when it loses its last one. Changes made in the same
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
be notified only when that symbol's quote changed, and at most once per frame. A quote in a
`quotes` message older than the stored one SHALL be ignored. A quote in a `snapshot` SHALL
always replace the stored one, whatever its time.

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
- **WHEN** a `quotes` message with an `AAPL` quote whose time is before T arrives
- **THEN** the stored quote is unchanged

#### Scenario: Older snapshot quote
- **GIVEN** a stored `AAPL` quote with time T
- **WHEN** a `snapshot` with an `AAPL` quote whose time is before T arrives
- **THEN** the stored quote is the snapshot's and consumers of `AAPL` are notified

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

### Requirement: Client subscription limit
The client SHALL keep at most 1,000 symbols subscribed on a connection, counting every symbol
it has sent in a `subscribe` and not since in an `unsubscribe`, whether the server knows it or
not. A symbol that gets its first consumer while 1,000 are subscribed SHALL wait, in the order
symbols got their first consumer, and the client SHALL log a warning in development naming it.

#### Scenario: One symbol over the limit
- **GIVEN** a `live` connection with no subscriptions
- **WHEN** consumers of 1,001 different valid symbols mount in the same task
- **THEN** exactly one `subscribe` is sent, with the first 1,000 symbols in mount order
- **AND** the 1,001st symbol is not sent, and in development a warning naming it is logged

#### Scenario: No warning in production
- **GIVEN** the app runs in production mode and 1,000 symbols are subscribed
- **WHEN** a consumer of another symbol mounts
- **THEN** that symbol waits and nothing is logged

### Requirement: Waiting symbols take freed places
When a subscribed symbol loses its last consumer while symbols are waiting, the client SHALL
subscribe the first waiting symbol, sending the `unsubscribe` for the released symbol before
the `subscribe` that takes its place. A waiting symbol that loses its last consumer SHALL leave
the queue without any message.

#### Scenario: Release makes room
- **GIVEN** a `live` connection with 1,000 subscribed symbols including `AAPL`, and `XOM`
  waiting
- **WHEN** the last consumer of `AAPL` unmounts
- **THEN** the client sends `unsubscribe` with `AAPL`, then `subscribe` with exactly `XOM`, in
  that order
- **AND** 1,000 symbols are subscribed

#### Scenario: The waiting consumer gets its price
- **GIVEN** `XOM` was waiting and has just been sent in a `subscribe`
- **WHEN** the `snapshot` for that `subscribe` arrives with a quote for `XOM`
- **THEN** the consumer of `XOM` is notified with that quote

#### Scenario: Waiting symbol released
- **GIVEN** 1,000 subscribed symbols, and `XOM` then `CVX` waiting
- **WHEN** the last consumer of `XOM` unmounts
- **THEN** no message is sent
- **WHEN** a subscribed symbol then loses its last consumer
- **THEN** the `subscribe` that follows its `unsubscribe` holds exactly `CVX`

### Requirement: Symbol format checked before sending
The client SHALL refuse locally a symbol that does not match the documented symbol format: it
is never sent, never counted toward the limit or queued, nothing is thrown to the consumer, and
a warning naming it is logged in development. Valid symbols retained in the same task are sent
as usual.

#### Scenario: Lower-case symbol
- **GIVEN** a `live` connection
- **WHEN** a consumer of `aapl` mounts
- **THEN** no message is sent
- **AND** in development a warning naming `aapl` is logged

#### Scenario: One bad symbol does not block a batch
- **GIVEN** a `live` connection
- **WHEN** consumers of `aapl` and `MSFT` mount in the same task
- **THEN** one `subscribe` with exactly `MSFT` is sent

### Requirement: Non-fatal server errors are logged
Every `error` from the server other than `unsupported_version`, including codes the client does
not know, SHALL be logged in development with its code. It SHALL NOT change the connection
state, close the socket or change any quote.

#### Scenario: Unknown symbol reported
- **GIVEN** a `live` connection
- **WHEN** an `error` with code `unknown_symbol` and `symbols` `["NOPE"]` arrives
- **THEN** in development it is logged with its code and symbols
- **AND** the state stays `live` and the socket stays open

#### Scenario: Unknown error code
- **GIVEN** a `live` connection
- **WHEN** an `error` with code `rate_limited` arrives
- **THEN** in development it is logged with its code
- **AND** the state stays `live` and the socket stays open

### Requirement: A socket that cannot be created is retried
When creating the WebSocket throws (for example an invalid `VITE_API_URL`, or a `ws://` address
from an `https` page), the client SHALL NOT throw to its caller and SHALL NOT stop retrying:
the attempt counts as failed, the state becomes `reconnecting` (or `offline` while the browser
reports it is offline) and the next attempt is scheduled with the normal backoff.

#### Scenario: Constructor throws on the first attempt
- **GIVEN** the browser is online and creating the socket throws
- **WHEN** the client starts
- **THEN** starting returns without throwing and the state is `reconnecting`
- **AND** one attempt is scheduled within the range for 0.5 s

#### Scenario: Creation succeeds later
- **GIVEN** creating the socket threw on the first two attempts
- **WHEN** the third attempt creates the socket and `hello` arrives
- **THEN** the state is `live` and the next lost connection is retried within the range for
  0.5 s

### Requirement: Reading a quote without subscribing
A consumer SHALL be able to read and follow a symbol's stored quote without counting as a
consumer for subscriptions: it is notified like any other consumer of that symbol, but it never
causes a `subscribe` or `unsubscribe` to be sent. A stored quote nobody reads or subscribes to
stays readable for 30 seconds (see "Quotes nobody watches are forgotten").

#### Scenario: Reader alone
- **GIVEN** a `live` connection with nothing subscribed and a stored quote for `AAPL` whose last
  consumer left less than 30 seconds ago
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

### Requirement: Hidden tab pauses the stream
While the page is hidden, the connection SHALL be paused, and when it is visible again it
SHALL be resumed, unless the user paused the stream. The hidden pause SHALL NOT change what the
Pause button reads, and the user's pause SHALL NOT end when the tab becomes visible. A
connection opened while the page is hidden SHALL start paused.

#### Scenario: Hiding the tab pauses
- **GIVEN** Markets with a `live` connection at 10 updates per second, not paused
- **WHEN** the page becomes hidden
- **THEN** a `config` with `paused` true is sent
- **AND** after the server has handled it, no `quotes` message arrives for 2 seconds

#### Scenario: Showing the tab resumes
- **GIVEN** the stream was paused because the page was hidden
- **WHEN** the page becomes visible
- **THEN** a `config` with `paused` false is sent and within 2 seconds a visible price changes
- **AND** the Pause button reads "Pause" throughout

#### Scenario: The user's pause outlasts a hidden tab
- **GIVEN** the user pressed "Pause"
- **WHEN** the page becomes hidden and then visible again
- **THEN** no `config` with `paused` false is sent and the button reads "Resume"

#### Scenario: Resume while hidden stays paused
- **GIVEN** the page is hidden and the stream was not paused by the user
- **WHEN** the user's pause is turned off (for example by leaving Markets)
- **THEN** no `config` with `paused` false is sent until the page is visible

#### Scenario: Reconnect while hidden
- **GIVEN** the page is hidden
- **WHEN** the connection drops and comes back
- **THEN** the first `config` on the new connection has `paused` true

#### Scenario: Stock page in a hidden tab
- **GIVEN** the page of `AAPL` with a `live` connection
- **WHEN** the page becomes hidden
- **THEN** a `config` with `paused` true is sent
- **WHEN** the page becomes visible
- **THEN** a `config` with `paused` false is sent and the live price of `AAPL` moves

### Requirement: Quotes nobody watches are forgotten
The stored quote of a symbol SHALL be removed once, for 30 seconds in a row, no consumer has
read it and no subscription has held it. A quote that a consumer reads, or that a subscription
holds, SHALL never be removed, whether the connection is up or down. A symbol shown again after
its quote was removed SHALL get a fresh quote from the `snapshot` of its `subscribe`.

#### Scenario: An unwatched quote is forgotten
- **GIVEN** a stored quote for `AAPL`, with no consumer reading it and no subscription holding it
- **WHEN** 30 seconds pass
- **THEN** no quote is stored for `AAPL`

#### Scenario: A consumer back in time keeps the quote
- **GIVEN** the last consumer of `AAPL` left 20 seconds ago and nothing subscribes to it
- **WHEN** a read-only consumer of `AAPL` mounts
- **THEN** it shows the stored `AAPL` quote
- **AND** the quote is still stored 30 seconds later, while that consumer stays

#### Scenario: A subscribed quote nobody reads is kept
- **GIVEN** the list holds a subscription to `AAPL` (a row near the screen) and no row reads it
- **WHEN** 30 seconds pass
- **THEN** the `AAPL` quote, with its sparkline, is still stored

#### Scenario: Prices on screen survive a disconnect
- **GIVEN** a row showing `AAPL`
- **WHEN** the connection is down for 60 seconds
- **THEN** the row still shows the last quote of `AAPL`

#### Scenario: A forgotten stock comes back fresh
- **GIVEN** the `AAPL` quote was forgotten after its row scrolled away
- **WHEN** the row of `AAPL` is shown again
- **THEN** a `subscribe` holding `AAPL` is sent and the row shows the price and sparkline of
  its `snapshot`

#### Scenario: The store does not grow with scrolling
- **GIVEN** the list at 20,000 stocks
- **WHEN** the user scrolls from the first row to the last and stops for 30 seconds
- **THEN** quotes are stored only for the symbols still read or subscribed
