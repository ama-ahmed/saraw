# Spec Delta

## MODIFIED Requirements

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
