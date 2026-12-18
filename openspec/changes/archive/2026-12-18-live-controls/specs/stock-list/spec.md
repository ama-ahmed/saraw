# Spec Delta

## MODIFIED Requirements

### Requirement: Stocks come from the server's list
The screen SHALL show one row per stock from `GET /api/stocks?count=N`, N being the chosen
stock count (see "Stocks setting in the toolbar"), with its symbol, company name and sector, and
SHALL show how many stocks there are.

#### Scenario: List loads
- **GIVEN** the server runs with the default universe
- **WHEN** the page opens
- **THEN** the first rows show stocks from the response, sorted by symbol
- **AND** the header shows the number of stocks in the response, as in `151 stocks`

#### Scenario: Invalid entries are skipped
- **GIVEN** the response holds 3 entries and one of them has the symbol `aapl`
- **WHEN** the list loads
- **THEN** the other 2 stocks are shown, the header shows `2 stocks`, and no row shows `aapl`

#### Scenario: Unusable response
- **GIVEN** `GET /api/stocks?count=151` answers 200 with `{"items":[]}`
- **WHEN** the page opens with nothing cached
- **THEN** the "Couldn't load the stock list" error is shown

#### Scenario: Fewer stocks than asked
- **GIVEN** `GET /api/stocks?count=20000` answers with 5,000 valid stocks
- **WHEN** the user picks `20,000`
- **THEN** the header shows `5,000 stocks`

### Requirement: The list is cached, prices are not
The list SHALL be kept in the browser's local storage for 24 hours, tied to the app's version,
and shown at once on the next visit while it is fetched again in the background. A cached list
SHALL pass the same checks as a fetched one when it is loaded back, and one that cannot be read
or holds no valid stock SHALL be ignored. The page SHALL work when the browser refuses access to storage. Live prices
SHALL never be stored.

#### Scenario: Second visit while offline
- **GIVEN** the list loaded once in this browser
- **WHEN** the page is opened again while the browser reports it is offline and
  `GET /api/stocks` cannot be reached
- **THEN** the stock rows are shown at once from the cache
- **AND** the offline banner is shown and the header shows `Offline`

#### Scenario: Server list changed
- **GIVEN** a cached list of 151 stocks
- **WHEN** the page is reloaded and `GET /api/stocks?count=151` now returns a list in which one
  company name differs
- **THEN** the cached rows are shown first and then the new name, without a reload

#### Scenario: Cache from another app version
- **GIVEN** a cached list written by a different app version
- **WHEN** the page opens and `GET /api/stocks` takes 2 seconds to answer
- **THEN** placeholder rows are shown until the response arrives, not the cached rows

#### Scenario: Damaged cache entry
- **GIVEN** a cached list from this app version of 151 stocks where one entry is `null`
- **WHEN** the page opens
- **THEN** the other 150 stocks are shown at once from the cache, with no error
- **AND** the list fetched from the server replaces them when it arrives

#### Scenario: Unreadable cache
- **GIVEN** a cached value from this app version whose list is not an array
- **WHEN** the page opens and `GET /api/stocks` takes 2 seconds to answer
- **THEN** placeholder rows are shown until the response arrives, and then the stock rows

#### Scenario: Cache with no valid stock
- **GIVEN** a cached list from this app version that is empty, or whose entries are all invalid
- **WHEN** the page opens and `GET /api/stocks` takes 2 seconds to answer
- **THEN** placeholder rows are shown until the response arrives, not "No stocks to show"

#### Scenario: Storage blocked
- **GIVEN** the browser throws on every access to `localStorage` and `sessionStorage`
- **WHEN** the page opens
- **THEN** the stock rows from the server are shown with live prices
- **AND** the stats readout shows values and "Pause" pauses the stream

#### Scenario: Prices are not stored
- **GIVEN** the list is shown with live prices for at least 5 seconds
- **WHEN** local storage and session storage are read
- **THEN** no stored value contains a `price`, `change` or `changePercent` field

### Requirement: Only the visible rows exist in the page
The list SHALL render only the rows in and near the viewport, whatever the number of stocks,
and SHALL tell assistive technology the total number of rows and each rendered row's position.

#### Scenario: 5,000 stocks
- **GIVEN** 5,000 stocks and a 1280 x 800 viewport
- **WHEN** the list is shown
- **THEN** fewer than 100 stock rows exist in the page
- **AND** the table has `aria-rowcount` 5,001 (the stocks and the header row) and each rendered
  stock row has an `aria-rowindex` matching its position

#### Scenario: 20,000 stocks
- **GIVEN** 20,000 stocks and a 1280 x 800 viewport
- **WHEN** the list is shown
- **THEN** fewer than 100 stock rows exist in the page and the table has `aria-rowcount` 20,001

#### Scenario: Scrolled to the end
- **GIVEN** 5,000 stocks
- **WHEN** the user scrolls to the bottom of the page
- **THEN** the last stock in the current order is shown in the last row

### Requirement: Smooth at stress size
In headless Chromium on a production build, with 20,000 stocks at 60 updates per second and 50 %
rows per tick over a 10 second run (5 seconds still, then 5 seconds scrolling), the 95th
percentile of frame work SHALL be under 8 ms and no long animation frame SHALL exceed 50 ms,
with at least 50 messages per second received.

#### Scenario: Stress run
- **GIVEN** the page runs a production build at `/?stocks=20000`
- **WHEN** the user picks 60 updates per second and `50%` rows per tick, and the run lasts 10
  seconds, 5 still and 5 scrolling at a steady speed
- **THEN** the 95th percentile of frame work is under 8 ms
- **AND** no long animation frame is longer than 50 ms
- **AND** the page received at least 50 messages per second on average

#### Scenario: Switching size under load
- **GIVEN** the page runs a production build at 60 updates per second and `50%` rows per tick
  with 151 stocks
- **WHEN** the user picks `20,000` and the list loads
- **THEN** no long animation frame is longer than 200 ms

### Requirement: Keyboard and screen reader access
Every control SHALL be reachable with the keyboard with a visible focus outline. Prices SHALL
NOT be announced as they change. The screen SHALL have no serious or critical axe violations
at 1280 x 800 and 375 x 812 in the live, loading, empty and error states.

#### Scenario: Tab order
- **GIVEN** the list is shown at 1280 x 800
- **WHEN** the user presses Tab from the top of the page
- **THEN** focus reaches the search box, the "Stocks" control, "Pause", the rows per tick control,
  the updates per second control and the Symbol and Sector headers, in page order, each with a visible outline

#### Scenario: Prices are not live regions
- **WHEN** the list is shown
- **THEN** no element containing a price, a stats value or a breadth count has `aria-live` or a
  live region role

#### Scenario: Axe
- **WHEN** axe runs on the live, loading, empty and error states at both sizes
- **THEN** it reports no violation of serious or critical impact

### Requirement: Desktop table and phone cards
At 640 px wide and above the screen SHALL show a table with a sticky header and the columns
Symbol (with company), Sector, Price, Change and Change %, then a narrow last column holding
each row's watchlist star, whose header is named "Watchlist" for assistive technology only.
Below 640 px it SHALL show cards with symbol, company, price and change percent, and the
watchlist star at the end. Rows SHALL keep a fixed height, truncating long text, and the page
SHALL never scroll sideways at 375 px.

#### Scenario: Desktop
- **GIVEN** a 1280 x 800 viewport
- **WHEN** the list is shown
- **THEN** a table with the headers Symbol, Sector, Price, Change and Change % is shown, and a
  last column header named "Watchlist" that is not visible
- **AND** every rendered row is 60 px high and holds a star button

#### Scenario: Phone
- **GIVEN** a 375 x 812 viewport
- **WHEN** the list is shown
- **THEN** the stocks are shown as cards, every rendered card is 68 px high and holds a star
  button, and the page is not wider than the viewport

#### Scenario: Touch targets on a phone
- **GIVEN** a 375 x 812 viewport
- **WHEN** the list is shown
- **THEN** the search box, the sort select, the "Stocks" control, "Pause", each rows-per-tick
  option, each updates-per-second option,
  the "Simulated prices" label, both view options and each card's star take taps over an area
  at least 40 px high

#### Scenario: Long company name
- **GIVEN** a 375 x 812 viewport
- **WHEN** the card of `BRK.B` (Berkshire Hathaway Inc. Class B) is shown
- **THEN** its name ends with an ellipsis and the card stays 68 px high

#### Scenario: Header stays on screen
- **GIVEN** a 1280 x 800 viewport
- **WHEN** the user scrolls down 2,000 px
- **THEN** the table's header row is still visible at the top of the viewport

## ADDED Requirements

### Requirement: Only the default list is stored
Only the default list (151 stocks) SHALL be kept in local storage. A list of another stock count
SHALL be kept in memory for the page session only, and shown at once when that count is picked
again while it is fetched again in the background.

#### Scenario: Large lists are not stored
- **GIVEN** the user picked `20,000` and the list loaded
- **WHEN** local storage is read
- **THEN** no stored value holds more than 151 stocks
- **WHEN** the user picks `151` and then `20,000` again in the same page session
- **THEN** the 20,000 rows are shown at once from memory while the list is fetched again

## REMOVED Requirements

### Requirement: Stats panel
**Reason**: Replaced by the always-visible stats readout in the toolbar (`market-controls`,
"Stats readout"), as in tablecn's rapid demo.
**Migration**: The "Stats" toggle, the floating panel and its session-storage key go; the readout
shows fps, p95 frame time, cells/s and messages/s at all times.
