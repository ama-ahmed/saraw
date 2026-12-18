# market-controls Specification

## Purpose

The Markets screen's controls for the live stream, modelled on tablecn's rapid data-grid demo:
how many stocks the list holds, Pause/Resume, rows per tick, an always-visible stats readout and
market breadth, so a tester can load the app and see what it costs.

## Requirements

### Requirement: Stocks setting in the toolbar
The Markets toolbar SHALL offer a "Stocks" choice of 151, 1,000, 5,000 and 20,000. The list SHALL
show the first that many stocks of the server's universe (`GET /api/stocks?count=N`). The default
is 151, the real stocks.

#### Scenario: Default
- **WHEN** the browser opens `/`
- **THEN** the "Stocks" control shows `151` and the header shows `151 stocks`
- **AND** the list was requested with `GET /api/stocks?count=151`

#### Scenario: Pick 20,000
- **GIVEN** Markets shows 151 stocks
- **WHEN** the user picks `20,000` in "Stocks"
- **THEN** the address becomes `/?stocks=20000`, replacing the current history entry
- **AND** the header shows `20,000 stocks` once the list has loaded
- **AND** a search for `ZAAAA` shows one row, a generated stock
- **AND** the search and the sort stay as they were

#### Scenario: Back to the default
- **GIVEN** the address is `/?view=watchlist&stocks=5000`
- **WHEN** the user picks `151`
- **THEN** the address becomes `/?view=watchlist`

#### Scenario: Server cannot be reached for the new size
- **GIVEN** Markets shows 151 stocks and `GET /api/stocks?count=1000` fails
- **WHEN** the user picks `1,000`
- **THEN** the "Couldn't load the stock list" error is shown with "Try again"
- **AND** the "Stocks" control shows `1,000`

### Requirement: Stocks setting in the address
The `stocks` query parameter SHALL select the list size when the page opens, so a link can be
shared. A value other than `151`, `1000`, `5000` or `20000`, or a repeated `stocks`, SHALL be
removed from the address (replacing the entry) and the default used.

#### Scenario: Shared link
- **WHEN** the browser opens `/?stocks=5000` directly
- **THEN** the "Stocks" control shows `5,000` and the header shows `5,000 stocks`

#### Scenario: Unusable value
- **WHEN** the browser opens `/?stocks=7&view=watchlist`, `/?stocks=abc` or
  `/?stocks=1000&stocks=5000`
- **THEN** the `stocks` parameter is removed from the address, the rest of it is kept, and the
  list holds 151 stocks

### Requirement: Pause and resume
A "Pause" button SHALL stop the price updates of the connection; while paused, it SHALL read
"Resume", and pressing it SHALL start them again. Leaving the Markets screen SHALL resume.

#### Scenario: Pause
- **GIVEN** Markets with a `live` connection at 10 updates per second
- **WHEN** the user presses "Pause"
- **THEN** a `config` with `paused` true is sent and the button reads "Resume"
- **AND** after the server has handled that `config`, no visible price changes and no `quotes`
  or `breadth` message arrives for 2 seconds
- **AND** the header still shows `Live`

#### Scenario: Resume
- **GIVEN** the stream is paused
- **WHEN** the user presses "Resume"
- **THEN** a `config` with `paused` false is sent, the button reads "Pause", and within 2
  seconds a visible price changes

#### Scenario: Scrolling while paused
- **GIVEN** the stream is paused
- **WHEN** the user scrolls to rows never shown before
- **THEN** those rows show a price from the `snapshot` of their `subscribe`

#### Scenario: Leaving Markets resumes
- **GIVEN** the stream is paused
- **WHEN** the user opens a stock's page
- **THEN** a `config` with `paused` false is sent and the stock's live price moves
- **WHEN** the user goes back to Markets
- **THEN** the button reads "Pause"

#### Scenario: Pause survives a reconnect
- **GIVEN** the stream is paused
- **WHEN** the connection drops and comes back
- **THEN** the first `config` on the new connection has `paused` true and the button reads
  "Resume"

### Requirement: Rows per tick
The toolbar SHALL offer "Rows per tick" 5 %, 20 % and 50 %, default 20 %, and send the choice to
the connection. The choice SHALL be kept while the tab is open, across screens and reconnects.

#### Scenario: Default
- **WHEN** the connection becomes live
- **THEN** its first `config` has `rowsPerTick` 20 and the option `20%` is selected

#### Scenario: Pick 50 %
- **GIVEN** a `live` connection
- **WHEN** the user picks `50%`
- **THEN** one `config` with `rowsPerTick` 50 is sent and `50%` is selected

#### Scenario: Keyboard
- **GIVEN** focus is on the selected option `20%`
- **WHEN** the user presses the right arrow key and then Enter or Space
- **THEN** focus moves to `50%` and `50%` becomes the selected option

### Requirement: Stats readout
The toolbar SHALL always show four numbers, each over the last second and refreshed once per
second: fps, p95 frame time in milliseconds, cells/s and messages/s. Refreshing them SHALL NOT
re-render the list or its rows.

#### Scenario: Live values
- **GIVEN** Markets with a `live` connection at 10 updates per second
- **WHEN** 3 seconds pass
- **THEN** the readout shows fps above 0, a p95 frame time with one decimal, cells/s above 0
  and messages/s of at least 5

#### Scenario: Cells counted per updated row
- **GIVEN** in the last second the rows of 40 symbols were updated
- **WHEN** the readout refreshes
- **THEN** cells/s shows 120 (three live cells per row: price, change and change %)

#### Scenario: Paused
- **GIVEN** the stream has been paused for 2 seconds
- **WHEN** the readout refreshes
- **THEN** cells/s shows 0 and messages/s shows at most 1

#### Scenario: No list re-render
- **GIVEN** Markets with 151 stocks and a `live` connection
- **WHEN** the readout refreshes 3 times
- **THEN** the list component and its rows did not re-render because of it

### Requirement: Toolbar on a phone
At 375 x 812 every header and filter control and the readout SHALL be visible without horizontal
scrolling, each control SHALL have a touch target of at least 40 px in height, and the Markets
screen SHALL have no serious or critical axe violation.

#### Scenario: Phone toolbar
- **GIVEN** a 375 x 812 viewport
- **WHEN** Markets is shown
- **THEN** search, sort, Sector, Stream settings, Pause, the readout and the breadth gauge are
  visible, and the page does not scroll horizontally
- **AND** axe reports no serious or critical violation

#### Scenario: Desktop toolbar
- **GIVEN** a 1280 x 800 viewport
- **WHEN** Markets is shown
- **THEN** axe reports no serious or critical violation and every control has an accessible name

### Requirement: Visible rows only
The list SHALL keep streaming only the rows on screen plus one screen above and below, at every
stock count; no control SHALL subscribe the whole list.

#### Scenario: 20,000 stocks
- **GIVEN** Markets with 20,000 stocks at a 1280 x 800 viewport
- **WHEN** the list is shown and the user scrolls for 2 seconds
- **THEN** at no time are more than three screens of rows subscribed for the list

### Requirement: Stream settings panel
The Stocks, Rows per tick and Updates per second controls SHALL be in a panel that slides in
from the right, opened by a "Stream settings" button in the Markets header whose label shows the
current values. Pause and the stats readout SHALL stay in the header. Each change in the panel
SHALL apply at once, as the controls did in the toolbar. The panel SHALL be modal, close with
Escape, its close button or a click outside, and return focus to the button.

#### Scenario: Open and change
- **GIVEN** Markets with 151 stocks at 10 updates per second and 20 % rows per tick
- **WHEN** the user presses "Stream settings"
- **THEN** a panel named "Stream settings" opens with focus inside it, showing Stocks 151,
  Rows per tick 20 % and Updates per second 10
- **WHEN** the user picks 60 updates per second
- **THEN** a `config` with tick rate 60 is sent at once and the button's label shows `60/s`

#### Scenario: Close
- **GIVEN** the panel is open
- **WHEN** the user presses Escape
- **THEN** the panel closes and focus is on "Stream settings"

#### Scenario: Prices keep moving
- **GIVEN** the panel is open and the connection is `live`
- **WHEN** 2 seconds pass
- **THEN** the stats readout shows messages/s above 0

#### Scenario: Phone
- **GIVEN** a 375 x 812 viewport
- **WHEN** the user opens the panel
- **THEN** it covers the screen's width, every option has a touch target at least 40 px high,
  and nothing scrolls sideways
