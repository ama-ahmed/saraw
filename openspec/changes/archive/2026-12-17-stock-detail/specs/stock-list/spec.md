# Spec Delta

## ADDED Requirements

### Requirement: Rows open the stock's page
Each row (desktop) and card (phone) SHALL be a link to its stock's page at `/stocks/{symbol}`,
named by the symbol and company name, so that a click anywhere on it, or Enter on it with the
keyboard, opens that page. The list SHALL keep meeting "Smooth at stress size".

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

### Requirement: The list keeps its place
Coming back to Markets with Back (or the stock page's "Markets" link, after arriving from the
list) SHALL show the list with the same search text, sort and scroll position as when it was
left.

#### Scenario: Back after a search and a scroll
- **GIVEN** the list sorted by sector Z to A, searched for "inc", and scrolled down 1,000 px
- **WHEN** the user opens a stock's page from its row and presses Back
- **THEN** the search box holds "inc", the sort is sector Z to A, the page is scrolled within
  a row's height of 1,000 px, and the row that was opened is on screen

#### Scenario: The back link
- **GIVEN** the user opened the page of `AAPL` from the list scrolled down 1,000 px
- **WHEN** the user follows the page's "Markets" link
- **THEN** the list is shown scrolled within a row's height of 1,000 px
- **AND** pressing Back then does not return to the page of `AAPL`

#### Scenario: A fresh visit starts at the top
- **GIVEN** the user opened the page of `AAPL` directly
- **WHEN** the user follows its "Markets" link
- **THEN** the list is shown at the top with no search and the default sort
