# stock-detail Specification

## Purpose

The stock page in the web app: one stock's facts, its live price, and a price history chart per
range that keeps up with the live price, loaded on demand so the first screen stays small.
Visual rules are in `docs/design.md`.

## Requirements

### Requirement: Stock facts
The stock page SHALL show the stock's company name as its main heading, its symbol, its sector
and its letter avatar, taken from the stock list (`GET /api/stocks`, cached as on Markets).
While the list is loading and nothing is cached, placeholders SHALL take their place.

#### Scenario: Facts shown
- **WHEN** the page of `AAPL` opens
- **THEN** the main heading is "Apple Inc.", and `AAPL` and `Technology` are shown

#### Scenario: Slow stock list
- **GIVEN** `GET /api/stocks` takes 2 seconds to answer and nothing is cached
- **WHEN** the page of `AAPL` opens
- **THEN** placeholders are shown in place of the name and sector
- **WHEN** the list arrives
- **THEN** "Apple Inc." and `Technology` are shown

### Requirement: Live price
The page SHALL show the stock's latest price, change and change percent from the price socket,
formatted and colored as on Markets, with the words "since previous close". It SHALL show an em
dash until the first quote, and the price SHALL flash on change under the same rules as a list
row. Prices SHALL NOT be live regions.

#### Scenario: Price arrives
- **GIVEN** the page of `AAPL` and a `live` connection
- **WHEN** the `snapshot` for `AAPL` arrives
- **THEN** the price shows like `$231.04` and the change and change percent show with sign and
  icon

#### Scenario: Price moves
- **GIVEN** the page of `AAPL` with a `live` connection
- **WHEN** a few seconds pass
- **THEN** the price shown changes at least once

#### Scenario: No quote yet
- **GIVEN** the connection is still `connecting`
- **WHEN** the page of `AAPL` opens
- **THEN** the price, change and change percent show `—`

#### Scenario: Flash
- **GIVEN** the page of `AAPL` shows a price, the connection is `live` and reduced motion is
  not set
- **WHEN** a higher price arrives
- **THEN** the price flashes in the up tint once

#### Scenario: Not announced
- **WHEN** the page of `AAPL` shows a price
- **THEN** no element containing the price has `aria-live` or a live region role

### Requirement: The page subscribes to its own stock
While the page of a known stock is open it SHALL hold a subscription to that symbol, and
release it when the page is left. It SHALL NOT subscribe to a symbol that is not in the stock
list.

#### Scenario: Deep link subscribes
- **GIVEN** a `live` connection with nothing subscribed
- **WHEN** the page of `AAPL` opens
- **THEN** a `subscribe` holding `AAPL` is sent

#### Scenario: Leaving releases
- **GIVEN** the page of `AAPL` was opened directly and holds the only subscription to `AAPL`
- **WHEN** the app moves to the page of `MSFT`
- **THEN** an `unsubscribe` holding `AAPL` is sent and a `subscribe` holding `MSFT`

#### Scenario: Unknown symbol is not subscribed
- **WHEN** the page of `NOPE` opens and the stock list has arrived
- **THEN** no `subscribe` holding `NOPE` is sent

### Requirement: Range tabs
The page SHALL offer the ranges 1D, 1W, 1M and 1Y as tabs, with 1D selected by default. The
selected range SHALL be kept in the address as `?range=`, replacing the current history entry.
An address with an unknown range SHALL show 1D.

#### Scenario: Default range
- **WHEN** the browser opens `/stocks/AAPL`
- **THEN** the 1D tab is selected and the chart shows the 1D history

#### Scenario: Switch range
- **GIVEN** the page of `AAPL` on 1D
- **WHEN** the user picks 1W
- **THEN** the 1W tab is selected, the address ends with `?range=1W`, and the chart and its
  text alternative show the past week

#### Scenario: Range from the address
- **WHEN** the browser opens `/stocks/AAPL?range=1Y`
- **THEN** the 1Y tab is selected and the chart shows the 1Y history

#### Scenario: Unknown range in the address
- **WHEN** the browser opens `/stocks/AAPL?range=5Y`
- **THEN** the 1D tab is selected and the address no longer holds `range=5Y`

#### Scenario: Keyboard
- **GIVEN** focus on the selected 1D tab
- **WHEN** the user presses the right arrow key
- **THEN** focus and selection move to 1W

### Requirement: History chart
The chart SHALL draw the selected range's history as a line over time, with a price scale and
a time scale. While the history loads, a placeholder of the chart's size SHALL take its place,
so nothing below it moves when the chart appears.

#### Scenario: Chart drawn
- **GIVEN** `GET /api/stocks/AAPL/history?range=1D` answers with 288 points
- **WHEN** the page of `AAPL` opens
- **THEN** the chart is drawn with those 288 points

#### Scenario: Slow history
- **GIVEN** the history takes 2 seconds to answer
- **WHEN** the page of `AAPL` opens
- **THEN** a placeholder marked busy for assistive technology is shown in the chart's place
- **WHEN** the history arrives
- **THEN** the chart replaces it and the range tabs have not moved

### Requirement: The chart follows the live price
While the page is open, the chart's last point SHALL move to the latest live price, at most 4
times a second, and a quote in a later interval than the last point SHALL add a point for that
interval. When the chart is drawn, it SHALL start from the latest live price, unless that price
is from an earlier interval than the history's last point: a quote older than the last point
SHALL be ignored. Live prices SHALL NOT re-render the chart's React component.

#### Scenario: Last point follows
- **GIVEN** the 1D chart of `AAPL` is drawn and its last point is in the current interval
- **WHEN** 60 quotes for `AAPL` arrive over one second, all in that interval
- **THEN** the chart's last point is updated at most 4 times in that second, the last time
  with the latest price, and no point is added

#### Scenario: A new interval adds a point
- **GIVEN** the 1D chart's last point is the interval starting 10:00
- **WHEN** a quote for `AAPL` with a `ts` at 10:05:10 arrives
- **THEN** a point for the interval starting 10:05 is added with that quote's price

#### Scenario: History older than the live price
- **GIVEN** a history whose last point is $100.00 and a stored live price of $101.00
- **WHEN** the chart is drawn
- **THEN** its last point is $101.00 at once

#### Scenario: Live price older than the history
- **GIVEN** a 1D history whose last point is the interval starting 10:05 at $105.00, and a
  stored live price of $100.00 with a `ts` at 09:40
- **WHEN** the chart is drawn
- **THEN** its last point stays $105.00
- **WHEN** a quote of $104.00 with a `ts` at 10:06 arrives
- **THEN** the last point is $104.00 and no point is added

#### Scenario: No React render per tick
- **GIVEN** the chart is drawn
- **WHEN** 100 quotes for its stock arrive
- **THEN** the chart's React component does not render again

#### Scenario: Range switch
- **GIVEN** the 1D chart follows live prices
- **WHEN** the user picks 1W
- **THEN** later quotes move the last point of the 1W chart only

### Requirement: Price at a point
Pointing at the chart with a mouse or a finger SHALL show, above the chart, the price and the
date and time (in the browser's time zone) of the nearest point. When the pointer leaves the
chart, that label SHALL be empty.

#### Scenario: Hover
- **GIVEN** the 1W chart of `AAPL` is drawn
- **WHEN** the pointer rests over the middle of the chart
- **THEN** a label shows a price like `$229.41` and a date and time
- **WHEN** the pointer leaves the chart
- **THEN** the label is empty

### Requirement: Text alternative
The chart SHALL have a text alternative that names the stock and the range and states the
first and last price, the change between them in dollars and percent, and the lowest and
highest price, taken from the loaded history. It SHALL NOT change with live prices.

#### Scenario: Summary
- **GIVEN** a 1W history of `AAPL` from $100.00 to $102.50 with a low of $99.00 and a high of
  $103.00
- **WHEN** the chart is drawn
- **THEN** its text alternative reads "Apple Inc. over the past week: from $100.00 to $102.50,
  up $2.50 (+2.50%). Low $99.00, high $103.00."

#### Scenario: Range names
- **WHEN** the ranges 1D, 1M and 1Y are picked in turn
- **THEN** the text alternative says "over the past day", "over the past month" and "over the
  past year"

### Requirement: History failed to load
When the history request fails (a network error, or a status other than 2xx and 404) the chart
area SHALL say so with a "Try again" button that repeats the request. The facts, the live price
and the range tabs SHALL keep working.

#### Scenario: Server error, then retry
- **GIVEN** the history of `AAPL` answers 500
- **WHEN** the page of `AAPL` opens
- **THEN** the chart area shows "Couldn't load the price history" and a "Try again" button
- **AND** the live price is still shown
- **WHEN** the endpoint answers normally again and the user presses "Try again"
- **THEN** the chart is drawn

### Requirement: Stock not found
When the history answers 404, or the stock list fetched from the server does not hold the
symbol, the page SHALL say that no stock has that symbol, with a link to Markets, and show no
price, tabs or chart. A cached list without the symbol SHALL NOT decide it alone.

#### Scenario: Unknown symbol
- **WHEN** the browser opens `/stocks/NOPE`
- **THEN** a heading "No stock called NOPE" and a link "Go to Markets" are shown
- **AND** no price, range tabs or chart are shown

#### Scenario: Stock newer than the cache
- **GIVEN** a cached list of 151 stocks and a server now running with 5,000
- **WHEN** the browser opens the page of a stock that only the new list holds
- **THEN** the page of that stock is shown once the list arrives, not "No stock called"

### Requirement: Stock list unavailable
When the stock list cannot be loaded and nothing is cached, the page SHALL say it couldn't load
the stock, with a "Try again" button that repeats the request.

#### Scenario: List error, then retry
- **GIVEN** `GET /api/stocks` answers 500 and nothing is cached
- **WHEN** the page of `AAPL` opens
- **THEN** "Couldn't load this stock" and a "Try again" button are shown
- **WHEN** the endpoint answers normally again and the user presses "Try again"
- **THEN** the page of `AAPL` is shown

### Requirement: Chart failures are contained
If the chart's code cannot be downloaded, or drawing the chart throws, the chart area SHALL say
"Couldn't load the chart" with a "Try again" button, and the rest of the page SHALL keep
working.

#### Scenario: Chart code unavailable
- **GIVEN** the request for the chart's code fails
- **WHEN** the page of `AAPL` opens
- **THEN** the chart area shows "Couldn't load the chart" and a "Try again" button, and the live
  price is still shown
- **WHEN** the code can be downloaded again and the user presses "Try again"
- **THEN** the chart is drawn

### Requirement: Offline
While the browser is offline and the history is not loaded, the chart area SHALL say the chart
needs a connection, and the chart SHALL load when the browser is back online, without a
reload. Facts from a cached list and the last known price SHALL still show.

#### Scenario: Offline deep link
- **GIVEN** the stock list loaded once in this browser
- **WHEN** the page of `AAPL` is opened while the browser is offline
- **THEN** "Apple Inc." is shown from the cache, the offline banner is shown, and the chart area
  says "You're offline. The chart will load when your connection is back."
- **WHEN** the browser is back online
- **THEN** the chart is drawn

### Requirement: The chart loads on demand
The chart's code SHALL be in its own file, downloaded only when a stock page is shown, and not
part of the first download, which SHALL stay at most 200 KB gzipped.

#### Scenario: Not on Markets
- **GIVEN** a production build
- **WHEN** Markets is opened and the list is shown
- **THEN** the file holding the chart library has not been requested

#### Scenario: Requested on a stock page
- **GIVEN** a production build with Markets shown
- **WHEN** the user opens the page of `AAPL`
- **THEN** the file holding the chart library is requested and the chart is drawn

#### Scenario: Build size
- **GIVEN** a production build
- **WHEN** the first download (the entry script and every script it preloads) is gzipped
- **THEN** it is at most 200 KB and does not include the chart library
- **AND** the gzipped size of the chart's file is printed

### Requirement: Desktop and phone layout
The page SHALL work at 1280 x 800 and at 375 x 812 without scrolling sideways. On a phone,
the range tabs and the back link SHALL take taps over an area at least 40 px high.

#### Scenario: Phone
- **GIVEN** a 375 x 812 viewport
- **WHEN** the page of `BRK.B` is shown with its chart
- **THEN** the page is not wider than the viewport and the chart fits its width
- **AND** each range tab and the "Markets" back link take taps over an area at least 40 px high

### Requirement: Keyboard and screen reader access
Every control on the page SHALL be reachable with the keyboard with a visible focus outline.
The page SHALL have no serious or critical axe violations at 1280 x 800 and 375 x 812 in the
live, loading, history error and not-found states.

#### Scenario: Tab order
- **GIVEN** the page of `AAPL` at 1280 x 800
- **WHEN** the user presses Tab from the top of the page
- **THEN** focus reaches the "Markets" back link and the selected range tab, in page order,
  each with a visible outline

#### Scenario: Axe
- **WHEN** axe runs on the live, loading, history error and not-found states at both sizes
- **THEN** it reports no violation of serious or critical impact

### Requirement: Changing the range keeps the rest of the address
Picking a range SHALL change only the `range` parameter of the address: every other parameter,
its order and its encoding SHALL stay exactly as they were.

#### Scenario: Other parameters kept as written
- **GIVEN** the page opened at `/stocks/AAPL?note=a%20b&range=1D&x=1`
- **WHEN** the user picks 1W
- **THEN** the address is `/stocks/AAPL?note=a%20b&range=1W&x=1`

#### Scenario: No range yet
- **GIVEN** the page opened at `/stocks/AAPL?note=a%20b`
- **WHEN** the user picks 1M
- **THEN** the address is `/stocks/AAPL?note=a%20b&range=1M`

#### Scenario: Unknown range removed without touching the rest
- **WHEN** the browser opens `/stocks/AAPL?note=a%20b&range=5Y`
- **THEN** the 1D tab is selected and the address is `/stocks/AAPL?note=a%20b`

### Requirement: The chart credit is shown with the chart
The "Chart by TradingView" credit SHALL be shown only while a chart is drawn: not while the
chart's code or the history loads, and not in the chart's error states.

#### Scenario: While the chart's code loads
- **GIVEN** the file holding the chart library takes 2 seconds to download
- **WHEN** the page of `AAPL` opens
- **THEN** the credit is not shown
- **WHEN** the chart is drawn
- **THEN** the credit "Chart by TradingView" is shown under the chart

#### Scenario: History failed
- **GIVEN** `GET /api/stocks/AAPL/history?range=1D` answers `500`
- **WHEN** the page of `AAPL` shows "Couldn't load the price history"
- **THEN** the credit is not shown
