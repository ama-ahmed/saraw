# stock-list Specification

## Purpose

The Markets screen: every stock the server offers in one live list that can be searched and
sorted, works on a phone, stays readable when the connection drops, and holds up at 5,000 rows
and 60 price updates a second. Visual rules are in `docs/design.md`.

## Requirements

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

### Requirement: Loading state
While the list is loading and nothing is cached, the screen SHALL show placeholder rows in the
list's shape, say that stocks are loading, and mark the list as busy for assistive technology.

#### Scenario: Slow response
- **GIVEN** `GET /api/stocks` takes 2 seconds to answer and nothing is cached
- **WHEN** the page opens
- **THEN** placeholder rows are shown, the header says `Loading stocks` and the list has
  `aria-busy="true"`
- **WHEN** the response arrives
- **THEN** stock rows replace the placeholders and the list is no longer busy

### Requirement: List failed to load
When the request for the list fails (network error or a status other than 2xx) and nothing is
cached, the list area SHALL show what went wrong and a "Try again" button that repeats the
request. The header and toolbar SHALL keep working.

#### Scenario: Server error, then retry
- **GIVEN** `GET /api/stocks` answers 500 and nothing is cached
- **WHEN** the page opens
- **THEN** the list area shows "Couldn't load the stock list" and a "Try again" button
- **AND** the connection chip still shows the connection state
- **WHEN** the endpoint answers normally again and the user presses "Try again"
- **THEN** the stock rows are shown

#### Scenario: Offline before the list ever loaded
- **GIVEN** the browser is offline and nothing is cached
- **WHEN** the page opens
- **THEN** the offline banner and the "Couldn't load the stock list" error are both shown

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

### Requirement: Live price per visible row
Each visible row SHALL show its stock's latest price, change and change percent from the price
socket, formatted as in `docs/design.md`. A row whose stock has no quote yet SHALL show an em
dash in those cells. A price update SHALL re-render only the cells of the rows whose quote
changed, never the list or other rows.

#### Scenario: Prices arrive
- **GIVEN** the list is shown and the connection is live
- **WHEN** the `snapshot` for the visible rows arrives
- **THEN** each visible row shows its price like `$1,234.56`

#### Scenario: No quote yet
- **GIVEN** the list is shown and the connection is still `connecting`
- **WHEN** the rows render
- **THEN** their price, change and change percent cells show `—`

#### Scenario: One stock changes
- **GIVEN** 20 rows are rendered with quotes
- **WHEN** a `quotes` batch changes only `AAPL`
- **THEN** only the cells of the `AAPL` row re-render
- **AND** the list component and the other rows do not re-render

### Requirement: Up and down shown three ways
Change and change percent SHALL show a sign, an up or down icon, and the gain or loss color.
Each cell SHALL take its direction from its own value as shown, rounded to two decimals, so a
value that shows as zero SHALL show no sign and no icon, in the muted color. A missing or
non-finite number SHALL show an em dash.

#### Scenario: Up
- **WHEN** a quote has change `1.24` and change percent `0.54`
- **THEN** the cells show `+1.24` and `+0.54%`, each with the up icon, in the gain color

#### Scenario: Down
- **WHEN** a quote has change `-2.13` and change percent `-0.51`
- **THEN** the cells show `−2.13` and `−0.51%` with the minus sign U+2212, each with the down
  icon, in the loss color

#### Scenario: Unchanged
- **WHEN** a quote has change `0` and change percent `0`
- **THEN** the cells show `0.00` and `0.00%` with no icon, in the muted color

#### Scenario: Rounds to zero
- **WHEN** a quote has change `-0.01` and change percent `-0.004`
- **THEN** the change cell shows `−0.01` with the down icon, in the loss color
- **AND** the change percent cell shows `0.00%` with no icon, in the muted color

#### Scenario: Not a number
- **WHEN** a formatter receives `NaN`, `Infinity` or no value
- **THEN** it returns `—`

### Requirement: Subscriptions follow the visible rows
The screen SHALL keep subscribed the symbols of the visible rows (the rows on screen, not those
under the content above the list or under the sticky table header) plus one screen of rows above
and below (as many rows as are visible), and nothing else for the list. It SHALL change
subscriptions only when the visible rows leave that range, and at most once per 150 ms; a burst
of changes sends its first and its last state.

#### Scenario: First view
- **GIVEN** 151 stocks and a viewport where 12 rows of the list are visible, scrolled to the top
- **WHEN** the list renders and the connection is live
- **THEN** one `subscribe` is sent with the symbols of the first 24 rows in display order
- **AND** no other symbol is subscribed for the list

#### Scenario: Small scroll stays inside the range
- **GIVEN** the first 24 rows are subscribed and rows 1 to 12 are visible
- **WHEN** the user scrolls down by 3 rows
- **THEN** no `subscribe` or `unsubscribe` is sent

#### Scenario: Scrolling past the range
- **GIVEN** the first 24 rows are subscribed
- **WHEN** the user scrolls so that rows 41 to 52 are visible and stops
- **THEN** within 150 ms the subscribed symbols for the list are those of rows 29 to 64
- **AND** the `unsubscribe` for rows that left comes before the `subscribe` for rows that
  entered

#### Scenario: Fast scrolling is throttled
- **GIVEN** a list of 5,000 stocks
- **WHEN** the user scrolls continuously for 1 second across hundreds of rows
- **THEN** subscription messages for the list are sent at most once per 150 ms
- **AND** within 150 ms after scrolling stops, the symbols subscribed for the list include every
  visible row and number at most three screens of rows (the window keeps its place while the
  visible rows stay inside it, so it can reach up to two screens past them on one side)

#### Scenario: Search narrows the subscriptions
- **GIVEN** the first 24 rows are subscribed
- **WHEN** the user searches for `AAPL`
- **THEN** within 150 ms `AAPL` is the only symbol subscribed for the list

#### Scenario: Returning rows show their last price
- **GIVEN** a row's stock was subscribed, got a price, then scrolled out and was released
- **WHEN** the row scrolls back into view
- **THEN** it shows its last known price at once, before the new `snapshot` arrives

### Requirement: Price flash
When a rendered row's price changes, its price cell SHALL flash with the gain tint for a rise
or the loss tint for a fall, fading out over about 700 ms. There SHALL be no flash when the user
prefers reduced motion, when the connection is not live, while the list scrolls, or for the
first price a row shows.

#### Scenario: Price rises
- **GIVEN** the `AAPL` row shows `$231.04` and the connection is live
- **WHEN** its price becomes `$231.10`
- **THEN** its price cell runs one animation from the gain tint to transparent

#### Scenario: Reduced motion
- **GIVEN** the user prefers reduced motion
- **WHEN** a rendered row's price changes
- **THEN** no animation runs on its price cell

#### Scenario: Not live
- **GIVEN** the connection is `reconnecting`
- **WHEN** a rendered row's price changes (for example from a quote that was still pending)
- **THEN** no animation runs on its price cell

#### Scenario: First price of a row
- **WHEN** a row that had no price, or just scrolled into view, shows its first price
- **THEN** no animation runs on its price cell

#### Scenario: A new change during a flash
- **GIVEN** a price cell is flashing
- **WHEN** the price changes again
- **THEN** the running animation is replaced, so at most one runs on that cell

### Requirement: Search
Typing in the search box SHALL show only stocks whose symbol or company name contains the text,
ignoring case and surrounding spaces. The header SHALL show the match count against the total,
and no match SHALL show an empty message with a "Clear search" button.

#### Scenario: By symbol
- **WHEN** the user types `aapl`
- **THEN** the `AAPL` row is shown and the header shows `1 of 151 stocks`

#### Scenario: By company name
- **WHEN** the user types ` micro `
- **THEN** the rows are the stocks whose name contains "micro" in any case, such as Microsoft
  and Micron, and no others

#### Scenario: No match
- **WHEN** the user types `zzz`
- **THEN** the list shows "No stocks match “zzz”" and a "Clear search" button
- **AND** the header shows `0 of 151 stocks`

#### Scenario: Clear search
- **GIVEN** the search `zzz` matched nothing
- **WHEN** the user presses "Clear search"
- **THEN** the search box is empty and has focus, and all stocks are shown

### Requirement: Sort
Rows SHALL be sorted by symbol from A to Z by default. The user SHALL be able to sort by symbol
or by sector, A to Z or Z to A (stocks in the same sector keep symbol order), and by Price,
Change or Change %, high to low or low to high. A price sort SHALL follow the order the server
sends about once a second (see `price-stream`, "Rank of the stocks"); between two orders the
prices keep updating live, so neighbouring rows can be out of order for up to a second.

#### Scenario: Default order
- **WHEN** the list loads
- **THEN** the rows are in symbol order from A to Z and the Symbol header has
  `aria-sort="ascending"`

#### Scenario: Sort by sector
- **WHEN** on desktop the user presses the Sector header
- **THEN** the rows are in sector order from A to Z, in symbol order within a sector
- **AND** the Sector header has `aria-sort="ascending"` and the Symbol header has none
- **WHEN** the user presses the Sector header again
- **THEN** the rows are in sector order from Z to A and the header has `aria-sort="descending"`

#### Scenario: Sort on a phone
- **GIVEN** a 375 px wide screen
- **WHEN** the user picks "Symbol, Z to A" in the sort select
- **THEN** the cards are in symbol order from Z to A

#### Scenario: Price columns
- **WHEN** the desktop table is shown
- **THEN** the Price, Change and Change % headers are buttons, and none has `aria-sort`

#### Scenario: Sort by price
- **GIVEN** the list of 151 stocks, live
- **WHEN** on desktop the user presses the Price header
- **THEN** the Price header has `aria-sort="descending"` and the Symbol header has none
- **AND** within 2 seconds the rows are in the reverse order of the latest `rank` by `price`
- **WHEN** the user presses the Price header again
- **THEN** the header has `aria-sort="ascending"` and the rows are in that `rank`'s order

#### Scenario: Rows follow a new order
- **GIVEN** the list sorted by Change % high to low with `AAPL` in the first row
- **WHEN** a `rank` by `changePercent` arrives in which `AAPL` is no longer the last symbol
- **THEN** `AAPL` leaves the first row and the stock that is last in that `rank` takes it

#### Scenario: Price sort on a phone
- **GIVEN** a 375 px wide screen
- **WHEN** the user picks "Change %, high to low" in the sort select
- **THEN** the cards follow the latest `rank` by `changePercent`, reversed

#### Scenario: Price sort with search and the watchlist view
- **GIVEN** the list sorted by Price, high to low
- **WHEN** the user searches for "inc" or switches to the watchlist view
- **THEN** the rows shown are the matching stocks, still in the rank's order

#### Scenario: Order held while paused or offline
- **GIVEN** the list sorted by Price
- **WHEN** the user pauses the stream, or the connection drops
- **THEN** the rows keep their order until a new `rank` arrives

#### Scenario: Before the first order
- **GIVEN** the list sorted by symbol
- **WHEN** the user presses the Change header and no `rank` by `change` has arrived yet
- **THEN** the rows keep their current order until it arrives

#### Scenario: Server sends no rank
- **GIVEN** a server that never sends `rank`
- **WHEN** the user sorts by Price
- **THEN** the rows stay in symbol order and nothing breaks

#### Scenario: Price sort leaves the server's rank off elsewhere
- **WHEN** the user sorts by symbol again, or leaves the Markets screen
- **THEN** the client sets `rankCount` to 0

### Requirement: Updates per second control
The screen SHALL offer 1, 10, 30 and 60 updates per second, show the rate in effect (the
server's default until the user picks one), and apply the chosen rate to the connection,
including after a reconnect.

#### Scenario: Default
- **WHEN** the connection becomes live with the server's default of 10
- **THEN** the option `10` is selected

#### Scenario: Pick 60
- **GIVEN** the connection is live
- **WHEN** the user picks `60`
- **THEN** one `config` message with tick rate 60 is sent and `60` is selected

#### Scenario: Kept after a reconnect
- **GIVEN** the user picked `60`
- **WHEN** the connection drops and comes back
- **THEN** a `config` message with tick rate 60 is sent on the new connection and `60` stays
  selected

#### Scenario: Keyboard
- **GIVEN** focus is on the selected option `10`
- **WHEN** the user presses the right arrow key and then Enter or Space
- **THEN** focus moves to `30` and `30` becomes the selected option

### Requirement: Connection state is always visible
The header SHALL show the connection state as a word with a dot (Connecting, Live, Reconnecting,
Offline) in an element that assistive technology announces politely. It SHALL NOT show a
"Simulated prices" label: the user asked to remove it; the README says the prices are
simulated.

#### Scenario: Live
- **WHEN** the server's `hello` arrives
- **THEN** the header shows `Live`

#### Scenario: Simulated prices described
- **WHEN** Markets or a stock's page is shown, in any connection state
- **THEN** no element named "Simulated prices" exists; the README says the prices come from a
  simulator

### Requirement: Disconnected banners keep the last prices
When the connection is not live after the list has shown, a banner SHALL say why and what
happens next, and the rows SHALL keep their last prices. The banner SHALL go away when the
connection is live again.

#### Scenario: Reconnecting
- **GIVEN** the list shows live prices
- **WHEN** the server closes the socket
- **THEN** the header shows `Reconnecting` and the banner says "Reconnecting to live prices."
- **AND** every visible row still shows its last price
- **WHEN** the connection is live again
- **THEN** the banner is gone and the header shows `Live`

#### Scenario: Offline
- **GIVEN** the list shows live prices
- **WHEN** the browser goes offline
- **THEN** the header shows `Offline` and the banner says "You're offline."
- **AND** every visible row still shows its last price

#### Scenario: Page out of date
- **WHEN** the server answers with an `error` with code `unsupported_version` and closes
- **THEN** the banner says "This page is out of date." with a "Reload" button
- **WHEN** the user presses "Reload"
- **THEN** the page reloads

### Requirement: Desktop table and phone cards
At 640 px wide and above the screen SHALL show a table with a sticky header and the columns
Symbol (with company), Sector, Price, Change, Change %, Day range, 1D, Volume and Market cap,
then a narrow last column holding each row's watchlist star, whose header is named "Watchlist"
for assistive technology only. Below 640 px it SHALL show cards with symbol, company, price and
change percent, and the watchlist star at the end. Rows SHALL keep a fixed height, truncating
long text, and the page SHALL never scroll sideways at 375 px; on desktop a table wider than
its box scrolls sideways inside the box.

#### Scenario: Desktop
- **GIVEN** a 1280 x 800 viewport
- **WHEN** the list is shown
- **THEN** a table with the headers Symbol, Sector, Price, Change, Change %, Day range, 1D,
  Volume and Market cap is shown, and a last column header named "Watchlist" that is not visible
- **AND** every rendered row is 60 px high and holds a star button

#### Scenario: Phone
- **GIVEN** a 375 x 812 viewport
- **WHEN** the list is shown
- **THEN** the stocks are shown as cards, every rendered card is 68 px high and holds a star
  button, and the page is not wider than the viewport

#### Scenario: Touch targets on a phone
- **GIVEN** a 375 x 812 viewport
- **WHEN** the list is shown
- **THEN** the search box, the sort select, the Sector dropdown, "Stream settings", "Pause",
  "Hide summary", each sector row, both view options and each card's star take taps over an area
  at least 40 px high

#### Scenario: Long company name
- **GIVEN** a 375 x 812 viewport
- **WHEN** the card of `BRK.B` (Berkshire Hathaway Inc. Class B) is shown
- **THEN** its name ends with an ellipsis and the card stays 68 px high

#### Scenario: Header stays on screen
- **GIVEN** a 1280 x 800 viewport
- **WHEN** the user scrolls the table down 2,000 px
- **THEN** the table's header row is still visible at the top of the table box

### Requirement: Only the visible rows exist in the page
The list SHALL render only the rows in and near the visible part of the table (on a phone, of
the viewport), whatever the number of stocks, and SHALL tell assistive technology the total
number of rows and each rendered row's position.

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
- **WHEN** the user scrolls the table to the bottom (on a phone, the page)
- **THEN** the last stock in the current order is shown in the last row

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

### Requirement: A failure in the list does not take the page down
An error while rendering the list area SHALL be contained to that area, which shows an error
with a "Try again" button; the header, the connection state and the toolbar SHALL keep working.

#### Scenario: Row render error
- **GIVEN** rendering a row throws
- **WHEN** the list renders
- **THEN** the list area shows an error with "Try again" and the header still shows the
  connection state
- **WHEN** the cause is gone and the user presses "Try again"
- **THEN** the list renders again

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

### Requirement: Small first download
The JavaScript the browser must download before the first screen can render SHALL be at most
200 KB gzipped.

#### Scenario: Production build size
- **GIVEN** a production build of the web app
- **WHEN** the entry script and every script it preloads are gzipped and added up
- **THEN** the total is at most 200 KB

### Requirement: Rows open the stock's page
Each row (desktop) and card (phone) SHALL be a link to its stock's page at `/stocks/{symbol}`,
named by the symbol and company name, so that a click anywhere on it except its watchlist star,
or Enter on it with the keyboard, opens that page. The list SHALL keep meeting "Smooth at stress
size".

#### Scenario: Click a row
- **GIVEN** the list at 1280 x 800
- **WHEN** the user clicks the Sector cell of the `MSFT` row
- **THEN** the page of `MSFT` is shown at `/stocks/MSFT`

#### Scenario: Tap a card
- **GIVEN** the list at 375 x 812
- **WHEN** the user taps the card of `AAPL`
- **THEN** the page of `AAPL` is shown

#### Scenario: Keyboard
- **GIVEN** focus on the link of the `AAPL` row, with a visible outline
- **WHEN** the user presses Enter
- **THEN** the page of `AAPL` is shown

#### Scenario: Link name
- **WHEN** the list is shown
- **THEN** the `AAPL` row's link has an accessible name holding `AAPL` and `Apple Inc.`

#### Scenario: The star is not part of the link
- **GIVEN** the list at 1280 x 800
- **WHEN** the user clicks the star of the `MSFT` row
- **THEN** Markets is still shown at `/` and the star shows as pressed
- **AND** the `MSFT` row's link does not contain the star

### Requirement: The list keeps its place
Coming back to Markets with Back (or the stock page's "Markets" link, after arriving from the
list) SHALL show the list with the same search text, sector filter, sort and scroll position (of
the table box on desktop, of the page on a phone) as when it was left.

#### Scenario: Back after a search and a scroll
- **GIVEN** the list sorted by sector Z to A, searched for "inc", and the table scrolled down
  1,000 px
- **WHEN** the user opens a stock's page from its row and presses Back
- **THEN** the search box holds "inc", the sort is sector Z to A, the table is scrolled within
  a row's height of 1,000 px, and the row that was opened is on screen

#### Scenario: The back link
- **GIVEN** the user opened the page of `AAPL` from the list with the table scrolled down
  1,000 px
- **WHEN** the user follows the page's "Markets" link
- **THEN** the list is shown with the table scrolled within a row's height of 1,000 px
- **AND** pressing Back then does not return to the page of `AAPL`

#### Scenario: A fresh visit starts at the top
- **GIVEN** the user opened the page of `AAPL` directly
- **WHEN** the user follows its "Markets" link
- **THEN** the list is shown at the top with no search, no sector filter and the default sort

#### Scenario: On a phone
- **GIVEN** a 375 x 812 viewport and the page scrolled down 1,000 px
- **WHEN** the user opens a stock's page from its card and presses Back
- **THEN** the page is scrolled within a card's height of 1,000 px

### Requirement: A card keeps its layout when prices arrive
On a phone, the space a card gives its symbol and company name SHALL NOT change when the card's
first price arrives or when a price gets longer or shorter; the price column keeps its width.

#### Scenario: First price
- **GIVEN** a 375 x 812 viewport, Markets shown and prices held back, so the card of `BRK.B`
  shows `—` for its price
- **WHEN** the first price of `BRK.B` arrives and is shown
- **THEN** the width of the card's company name is the same as before, within 1 px

#### Scenario: Longer price
- **GIVEN** a 375 x 812 viewport and the card of a stock whose price is `$9.99`
- **WHEN** its price becomes `$1,234.56`
- **THEN** the width of the card's company name is the same as before, within 1 px

### Requirement: Empty states have a visible outline
The outline of the list's empty states (no search match, and the empty watchlist) SHALL contrast
with the background behind it at a ratio of at least 3:1.

#### Scenario: No match
- **GIVEN** the search `zzz` matched nothing
- **WHEN** the empty state is shown at 1280 x 800 and at 375 x 812
- **THEN** its border's color has a contrast ratio of at least 3:1 with the page background
  behind it

#### Scenario: Empty watchlist
- **GIVEN** nothing saved in the watchlist
- **WHEN** the Watchlist view is shown
- **THEN** its empty state's border has a contrast ratio of at least 3:1 with the page
  background behind it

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

### Requirement: Only the table scrolls on desktop
At 640 px wide and above, Markets SHALL fill the window's height and the page SHALL NOT scroll:
the table SHALL take the height left under the blocks above it, at least 220 px, and scroll
inside its own box with its header row pinned at the top of the box. When the window's height
changes (a resize or a browser zoom) the table SHALL grow or shrink with it. Below 640 px the
page SHALL scroll as a whole. The table box SHALL be reachable with the keyboard and scroll with
the arrow and page keys.

#### Scenario: Fits the window
- **GIVEN** a 1280 x 800 viewport and 151 stocks
- **WHEN** Markets is shown
- **THEN** the page is not taller than the viewport
- **AND** the table box ends within 24 px of the bottom of the viewport

#### Scenario: Grows with the window
- **GIVEN** a 1280 x 800 viewport showing Markets
- **WHEN** the viewport becomes 1280 x 1200
- **THEN** the table box is about 400 px taller and more rows are rendered

#### Scenario: Header pinned while the table scrolls
- **GIVEN** a 1280 x 800 viewport and 1,000 stocks
- **WHEN** the user scrolls the table down 2,000 px
- **THEN** the page's own scroll position is still 0, the table's header row is visible at the
  top of the table box, and the summary and the search box are still visible

#### Scenario: A short window
- **GIVEN** a 1280 x 500 viewport
- **WHEN** Markets is shown with the summary open
- **THEN** the table box is at least 220 px high and the page scrolls to reach it

#### Scenario: Keyboard
- **GIVEN** a 1280 x 800 viewport
- **WHEN** the user tabs to the table box and presses Page Down
- **THEN** the table scrolls and the page does not

#### Scenario: Phone
- **GIVEN** a 375 x 812 viewport
- **WHEN** the user scrolls down 1,000 px
- **THEN** the page itself scrolls and the cards move with it

### Requirement: Summary strip
Above the filters Markets SHALL show a summary: market breadth as a gauge with the share of
stocks up and the advancing, declining and unchanged counts (from `breadth`); the top gainer and
the top loser with their change %; and the 3 most active stocks by volume with their volume
(from `summary`). Before the first message each value SHALL show `—`. It SHALL keep its last
values while paused or offline. Its updates SHALL NOT re-render the list or its rows.

#### Scenario: Values arrive
- **GIVEN** Markets with 151 stocks and a `live` connection
- **WHEN** 2 seconds pass
- **THEN** the gauge shows a percentage and three counts that add up to 151
- **AND** a top gainer, a top loser and 3 most active stocks are shown

#### Scenario: Older server
- **GIVEN** a server that never sends `summary`
- **WHEN** Markets is shown for 5 seconds
- **THEN** the movers and most active show `—`, the breadth gauge still works, and nothing else
  is affected

#### Scenario: No list re-render
- **GIVEN** Markets with a `live` connection
- **WHEN** 3 `summary` messages arrive
- **THEN** the list component and its rows did not re-render because of them

### Requirement: Sectors today
Markets SHALL show one row per sector of the chosen list, sorted by sector name from A to Z and
kept in that order when the figures change. Each row SHALL show the sector's full name, a bar
from a centre line (to the right for a rise, to the left for a fall, its length in proportion
to the average change), the signed average change % and how many of its stocks are up and down,
from the latest `summary`, never by colour alone. Pressing a row SHALL filter the table to that
sector; pressing the selected row again SHALL clear the filter. The rows SHALL fill one column
on a phone, two from 1,024 px and three from 1,280 px, column by column, with no sideways
scrolling.

#### Scenario: Tiles
- **GIVEN** Markets with 151 stocks and a `live` connection
- **WHEN** a `summary` arrives
- **THEN** one row per sector of the message is shown, sorted by sector name, each with a
  signed percentage and up and down counts

#### Scenario: Fixed order
- **GIVEN** the rows show a summary whose best sector is "Energy"
- **WHEN** a later `summary` has "Technology" first and "Energy" last
- **THEN** the rows are still in the same A to Z order, and only their figures changed

#### Scenario: Bars
- **GIVEN** a summary where Energy averages −0.61 % and Technology +0.42 %
- **THEN** the Energy bar extends left of the centre line, the Technology bar right of it, and
  the Energy bar is the longer

#### Scenario: All sectors in view
- **GIVEN** a 1280 x 800 viewport and 151 stocks
- **WHEN** the summary is shown
- **THEN** every sector row is fully inside the viewport's width and the rows do not scroll
  sideways

#### Scenario: Filter from a tile
- **WHEN** the user presses the "Energy" row
- **THEN** only Energy stocks are in the table, the row is marked pressed, and the Sector
  dropdown shows "Energy"
- **WHEN** the user presses it again
- **THEN** every stock is shown again

### Requirement: Sector filter
Markets SHALL offer a "Sector" dropdown with "All sectors" and the sectors of the loaded list
from A to Z. Choosing one SHALL show only that sector's stocks, in the current order and
together with the search and the watchlist view, and SHALL show a chip naming it that clears
the filter, and the count "N of M stocks". Each desktop row's sector SHALL be a button that sets
the filter to it. The filter SHALL be kept when coming back to Markets with Back, and SHALL NOT
change the subscriptions beyond the rows shown.

#### Scenario: Choose a sector
- **GIVEN** 151 stocks
- **WHEN** the user picks "Health Care" in the Sector dropdown
- **THEN** every row is a Health Care stock, a "Health Care" chip is shown, and the count reads
  "N of 151 stocks" with N the number of Health Care stocks

#### Scenario: Clear with the chip
- **GIVEN** the filter set to "Health Care"
- **WHEN** the user presses the chip
- **THEN** every stock is shown, the dropdown shows "All sectors" and the chip is gone

#### Scenario: From a row
- **WHEN** on desktop the user presses the sector of the `XOM` row
- **THEN** the filter is "Energy"

#### Scenario: With search, sort and the watchlist view
- **GIVEN** the filter set to "Technology" and the list sorted by Price, high to low
- **WHEN** the user searches for "micro"
- **THEN** the rows are the Technology stocks matching "micro", still in the price order

#### Scenario: Kept on Back
- **GIVEN** the filter set to "Financials"
- **WHEN** the user opens a stock's page from its row and presses Back
- **THEN** the filter is still "Financials"

### Requirement: Hide summary
A "Hide summary" button SHALL fold away the summary strip and the sector tiles, and the table
SHALL take the freed height; the button then reads "Show summary". The choice SHALL be kept for
the next visit in this browser.

#### Scenario: Hide and show
- **GIVEN** a 1280 x 800 viewport with the summary shown
- **WHEN** the user presses "Hide summary"
- **THEN** the summary and the tiles are gone, the table box is taller, and the button reads
  "Show summary" with `aria-expanded="false"`
- **WHEN** the page is reloaded
- **THEN** the summary is still hidden

### Requirement: Day range, 1D, volume and market cap
Each desktop row SHALL show, besides symbol, sector, price, change and change %: the day range
(the session low and high from the stock's quote, a marker at the price and a tick at the
previous close), a line of the day from the snapshot's `spark` whose last point follows the live
price, the volume (`12.4M`) and the market cap (`$3.48T`, `$675B`). A value not received yet
SHALL show `—`. Volume and Market cap SHALL be sortable, high to low first.

#### Scenario: Columns
- **GIVEN** a 1280 x 800 viewport and a `live` connection
- **WHEN** a row's snapshot has arrived
- **THEN** the row shows a day range, a 1D line, a volume and a market cap

#### Scenario: Line follows the price
- **GIVEN** a row showing its 1D line
- **WHEN** a quote with a new price arrives for it
- **THEN** the line's last point moves to the new price

#### Scenario: Sort by market cap
- **WHEN** the user presses the Market cap header
- **THEN** the rows are in market cap order, largest first, and the header has
  `aria-sort="descending"`

#### Scenario: Sort by volume
- **WHEN** the user presses the Volume header
- **THEN** within 2 seconds the rows follow the latest `rank` by `volume`, reversed
