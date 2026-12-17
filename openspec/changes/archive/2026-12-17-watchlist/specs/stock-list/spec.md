# Spec Delta

## MODIFIED Requirements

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
- **THEN** the search box, the sort select, each updates-per-second option, the "Stats" toggle,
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
