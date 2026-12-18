# Spec Delta

## MODIFIED Requirements

### Requirement: Range tabs
The page SHALL offer the ranges 1D, 1W, 1M and 1Y as four range cards above the chart, named
"Past day", "Past week", "Past month" and "Past year", forming a tab list named "Range" with 1D
selected by default. The selected range SHALL be kept in the address as `?range=`, replacing
the current history entry. An address with an unknown range SHALL show 1D.

#### Scenario: Default range
- **WHEN** the browser opens `/stocks/AAPL`
- **THEN** the "Past day" card is the selected tab and the chart shows the 1D history

#### Scenario: Switch range
- **GIVEN** the page of `AAPL` on 1D
- **WHEN** the user picks the "Past week" card
- **THEN** it is the selected tab, the address ends with `?range=1W`, and the chart and its
  text alternative show the past week

#### Scenario: Range from the address
- **WHEN** the browser opens `/stocks/AAPL?range=1Y`
- **THEN** the "Past year" card is the selected tab and the chart shows the 1Y history

#### Scenario: Unknown range in the address
- **WHEN** the browser opens `/stocks/AAPL?range=5Y`
- **THEN** the "Past day" card is the selected tab and the address no longer holds `range=5Y`

#### Scenario: Keyboard
- **GIVEN** focus on the selected "Past day" card
- **WHEN** the user presses the right arrow key
- **THEN** focus and selection move to "Past week"

### Requirement: Desktop and phone layout
The page SHALL work at 1280 x 800 and at 375 x 812 without scrolling sideways. From 1,024 px
wide it SHALL show two columns: the range cards above the chart on the left, the price panel
above the live ticks on the right. Narrower, it SHALL show one column in this order: the price
panel, the range cards, the chart, the live ticks. On a phone, the range cards and the back link
SHALL take taps over an area at least 40 px high.

#### Scenario: Desktop
- **GIVEN** a 1280 x 800 viewport
- **WHEN** the page of `AAPL` is shown with its chart
- **THEN** the range cards are above the chart, the price panel is to the right of the chart,
  and the live ticks are under the price panel

#### Scenario: Phone
- **GIVEN** a 375 x 812 viewport
- **WHEN** the page of `BRK.B` is shown with its chart
- **THEN** the page is not wider than the viewport and the chart fits its width
- **AND** the price panel comes before the range cards, and the range cards before the chart
- **AND** each range card and the "Markets" back link take taps over an area at least 40 px high

## ADDED Requirements

### Requirement: Range returns
Each range card SHALL show the stock's signed change % over its range, from the first point of
that range's history to the latest price, and its lowest and highest price over the range as
"$low – $high", the latest price included. The page SHALL request the four ranges' histories
when it opens. A card SHALL show `—` for its figures until its history arrives, and SHALL still
pick its range.

#### Scenario: Returns shown
- **GIVEN** the page of `AAPL`, a `live` connection and the four histories loaded
- **THEN** each card shows a signed change % like `+2.35%` and a range like `$219.12 – $238.31`
- **AND** the "Past year" card's change equals the change from the first point of the 1Y
  history to the price shown, to two decimals

#### Scenario: Four histories on open
- **WHEN** the page of `AAPL` opens
- **THEN** the histories for 1D, 1W, 1M and 1Y are requested
- **WHEN** the user then picks "Past month"
- **THEN** no new history request is made and the chart shows the 1M history

#### Scenario: Before its history
- **GIVEN** the 1W history takes 2 seconds to answer
- **WHEN** the page of `AAPL` opens
- **THEN** the "Past week" card shows `—` for its change and range
- **WHEN** the history arrives
- **THEN** the card shows its change and range

#### Scenario: Cards follow the price
- **GIVEN** the page of `AAPL` with the four histories loaded and a `live` connection
- **WHEN** a new price arrives
- **THEN** the "Past day" card's change is recomputed from that price

### Requirement: Chart heading and marks
Above the chart the page SHALL show "{symbol} over the past {day, week, month or year}"
followed by the range's signed change %. The line SHALL be drawn in the gain colour when that
change is up, the loss colour when down, and a neutral colour when unchanged. The highest and
lowest points of the range SHALL be marked and labelled "High $X" and "Low $Y". On 1D the chart
SHALL show a dashed line at the previous close (price minus change) labelled "Previous close".

#### Scenario: Heading
- **GIVEN** the page of `AAPL` on 1W with its history loaded
- **THEN** the text above the chart reads "AAPL over the past week" followed by the same
  signed change % as the "Past week" card

#### Scenario: High and low marked
- **GIVEN** the page of `AAPL` on 1M with its history loaded
- **THEN** the chart shows a "High" label with the highest price of the 1M history and a "Low"
  label with its lowest

#### Scenario: Previous close on 1D only
- **GIVEN** the page of `AAPL` on 1D with a price shown
- **THEN** the chart shows a "Previous close" line
- **WHEN** the user picks "Past week"
- **THEN** the chart shows no "Previous close" line

### Requirement: Price panel
Next to the chart the page SHALL show a price panel: the live price, change and change % since
previous close (as in "Live price"), the day range (the quote's `low` and `high`) as a bar with
a marker at the price, the volume (the quote's) and the average volume (the stock list's) side
by side, the previous close (price minus change) and the market cap. Figures from quotes
SHALL show `—` until the first quote.

#### Scenario: Panel figures
- **GIVEN** the page of `AAPL` and a quote with price `231.04`, change `-0.62`, low `228.68`,
  high `232.10` and volume `22100`, and a stock list with average volume `31400` and market cap
  `3480000000000`
- **THEN** the panel shows "Day range" with `$228.68` and `$232.10`, "Volume" `22.1K`, "Average
  volume" `31.4K`, "Previous close" `$231.66` and "Market cap" `$3.48T`

#### Scenario: Before the first quote
- **GIVEN** the connection is still `connecting`
- **WHEN** the page of `AAPL` opens
- **THEN** the day range, volume and previous close show `—`, and the average volume and market
  cap are shown

### Requirement: Live ticks
Under the price panel the page SHALL list the last nine price updates of the stock received
since the page opened, newest first, each with its local time as `HH:MM:SS`, ▲ or ▼, the price
and the signed change from the update before it. Before the first update it SHALL say "Waiting
for the first update…". The list SHALL NOT be a live region, and SHALL start empty each time the
page opens.

#### Scenario: Ticks arrive
- **GIVEN** the page of `AAPL` with a `live` connection
- **WHEN** a few seconds pass
- **THEN** the list shows at least one update, the newest first, its price equal to the price
  shown

#### Scenario: At most nine
- **GIVEN** the page of `AAPL` after 12 price updates
- **THEN** the list shows exactly 9 updates

#### Scenario: Not announced
- **WHEN** the list shows updates
- **THEN** neither the list nor any element in it has `aria-live` or a live region role

#### Scenario: Fresh on each visit
- **GIVEN** the page of `AAPL` showed updates
- **WHEN** the user goes back to Markets and opens `AAPL` again
- **THEN** the list starts with "Waiting for the first update…" or with updates received after
  the page opened again
