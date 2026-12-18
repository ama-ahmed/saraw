# navigation Specification

## Purpose

Gives every screen of the web app its own address, so a stock can be linked to, reloaded and
reached with the browser's Back and Forward buttons, without reloading the app in between.

## Requirements

### Requirement: One address per screen
The web app SHALL show Markets at `/`, a stock's page at `/stocks/{symbol}` and a "Page not
found" screen, with a link to Markets, at any other path. Opening any of these addresses
directly, or reloading it, SHALL show the same screen.

#### Scenario: Markets
- **WHEN** the browser opens `/`
- **THEN** the Markets screen is shown

#### Scenario: Deep link to a stock
- **WHEN** the browser opens `/stocks/BRK.B` directly
- **THEN** the page of `BRK.B` (Berkshire Hathaway Inc. Class B) is shown
- **WHEN** the page is reloaded
- **THEN** the page of `BRK.B` is shown again

#### Scenario: Unknown path
- **WHEN** the browser opens `/nope/at/all`
- **THEN** a heading "Page not found" and a link "Go to Markets" are shown
- **WHEN** the user follows "Go to Markets"
- **THEN** the Markets screen is shown at `/`

### Requirement: Moving between screens keeps the app running
Following a link inside the app SHALL change the address and the screen without reloading the
page, and the price connection SHALL stay open across screens. Links SHALL be real links with
an address, so the browser's own ways to open them elsewhere keep working.

#### Scenario: No reload and one connection
- **GIVEN** the Markets screen with a `live` connection
- **WHEN** the user opens a stock's page from the list and goes back
- **THEN** the page did not reload and no second price connection was opened

#### Scenario: Open in a new tab
- **WHEN** the row of `AAPL` is shown
- **THEN** it holds a link whose address is `/stocks/AAPL`
- **AND** a click with a modifier key (Ctrl, Cmd, Shift or Alt) or the middle button is left
  to the browser

### Requirement: Back and Forward
The browser's Back and Forward buttons SHALL move between the screens in the order they were
shown. Changing a setting inside a screen (the chart's range, the list's All or Watchlist view)
SHALL replace the current history entry instead of adding one.

#### Scenario: Back to the list and forward again
- **GIVEN** the user opened Markets, then the page of `AAPL`
- **WHEN** the user presses Back
- **THEN** Markets is shown at `/`
- **WHEN** the user presses Forward
- **THEN** the page of `AAPL` is shown again

#### Scenario: Range changes do not pile up
- **GIVEN** the user opened Markets, then the page of `AAPL`, then picked the ranges 1W and 1Y
- **WHEN** the user presses Back once
- **THEN** Markets is shown

#### Scenario: View changes do not pile up
- **GIVEN** the user opened the page of `AAPL` directly, then followed its "Markets" link, then
  picked "Watchlist" and "All" on Markets
- **WHEN** the user presses Back once
- **THEN** the page of `AAPL` is shown

### Requirement: Symbols in the address are upper-case
A stock address whose symbol has lower-case letters SHALL be replaced with the upper-case one,
without adding a history entry, and show that stock.

#### Scenario: Lower-case address
- **WHEN** the browser opens `/stocks/aapl`
- **THEN** the address becomes `/stocks/AAPL` and the page of `AAPL` is shown
- **AND** pressing Back does not return to `/stocks/aapl`

### Requirement: Focus, scroll and title follow the screen
After a navigation inside the app, focus SHALL move to the new screen's main heading, and the
browser tab's title SHALL name the screen. A screen opened from a link SHALL start at the top
of the page; Back SHALL restore the place the list had (see `stock-list`).

#### Scenario: Opening a stock from the list
- **GIVEN** the list scrolled down 2,000 px
- **WHEN** the user opens the page of a stock from its row
- **THEN** the page is at the top, focus is on its main heading, and the tab title starts with
  the stock's symbol and company name

#### Scenario: Titles
- **WHEN** Markets, the page of `AAPL` and an unknown path are shown in turn
- **THEN** the tab titles are "Markets – Mini Trading App", "AAPL, Apple Inc. – Mini Trading
  App" and "Page not found – Mini Trading App"

#### Scenario: First load does not move focus
- **WHEN** the browser opens `/stocks/AAPL` directly
- **THEN** focus is not moved by the app

### Requirement: A screen that fails to render shows an error, not a blank page
A render error on any screen that no inner area catches (the list and the chart keep their own)
SHALL replace the screen with a "Something went wrong" screen holding a "Reload page" button and
a "Go to Markets" link, with the tab title "Something went wrong – Mini Trading App". Moving to
another address SHALL show that address's screen again. The price connection SHALL stay open.

#### Scenario: Error on the stock page
- **GIVEN** rendering the stock page's title row throws
- **WHEN** the browser opens `/stocks/AAPL`
- **THEN** a heading "Something went wrong", a "Reload page" button and a "Go to Markets" link
  are shown, and the tab title is "Something went wrong – Mini Trading App"
- **AND** the price connection is still open

#### Scenario: Leaving the failed screen
- **GIVEN** the "Something went wrong" screen shown for `/stocks/AAPL`
- **WHEN** the user follows "Go to Markets"
- **THEN** the Markets screen is shown at `/` with its list

#### Scenario: Reload page
- **GIVEN** the "Something went wrong" screen
- **WHEN** the user presses "Reload page"
- **THEN** the browser reloads the current address

#### Scenario: Inner areas keep their own errors
- **GIVEN** rendering a row of the list throws
- **WHEN** Markets is shown
- **THEN** the list area shows its own error with "Try again", and the "Something went wrong"
  screen is not shown

#### Scenario: Keyboard and screen reader
- **WHEN** the "Something went wrong" screen replaces a screen after a navigation inside the app
- **THEN** focus is on its heading, and both controls are reachable with the keyboard with a
  visible focus outline

### Requirement: The stock count follows the user between screens
When Markets shows a stock count other than the default, links from Markets to a stock's page,
and from that page back to Markets, SHALL carry the same `stocks` parameter. A stock's page SHALL
look its stock up in the list of that count (151 without the parameter).

#### Scenario: Generated stock from a large list
- **GIVEN** Markets at `/?stocks=20000`
- **WHEN** the user opens the page of a generated stock `Z…` from its row
- **THEN** the address is `/stocks/Z…?stocks=20000` and the page shows that stock's name
- **WHEN** the user follows the page's "Markets" link
- **THEN** Markets is shown at `/?stocks=20000` with 20,000 stocks

#### Scenario: Range and count together
- **GIVEN** the page at `/stocks/AAPL?stocks=5000`
- **WHEN** the user picks the range 1W
- **THEN** the address is `/stocks/AAPL?stocks=5000&range=1W`

#### Scenario: Default count adds nothing
- **GIVEN** Markets at `/`
- **WHEN** the user opens the page of `AAPL` from its row
- **THEN** the address is `/stocks/AAPL`

#### Scenario: Stock outside the count
- **WHEN** the browser opens the page of a generated stock without `stocks` in the address
- **THEN** the "not found" state of the stock page is shown, as for any symbol the list does not
  hold
