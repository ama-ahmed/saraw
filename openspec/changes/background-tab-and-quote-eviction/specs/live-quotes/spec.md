## ADDED Requirements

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

## MODIFIED Requirements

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
