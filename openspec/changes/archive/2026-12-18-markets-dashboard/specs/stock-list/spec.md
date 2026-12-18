# Spec Delta

## ADDED Requirements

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
Markets SHALL show one tile per sector of the chosen list, from the latest `summary`, in its
order (best average change first): the sector's full name, its average change %, and how many
of its stocks are up and down, coloured by the size and direction of the change and never by
colour alone. Pressing a tile SHALL filter the table to that sector; pressing the selected tile
again SHALL clear the filter. When the tiles do not fit the width they SHALL scroll sideways,
not wrap the page.

#### Scenario: Tiles
- **GIVEN** Markets with 151 stocks and a `live` connection
- **WHEN** a `summary` arrives
- **THEN** one tile per sector of the message is shown, in the message's order, each with a
  signed percentage and up and down counts

#### Scenario: Filter from a tile
- **WHEN** the user presses the "Energy" tile
- **THEN** only Energy stocks are in the table, the tile is marked pressed, and the Sector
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

## MODIFIED Requirements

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
  "Hide summary", each sector tile, both view options and each card's star take taps over an area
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
