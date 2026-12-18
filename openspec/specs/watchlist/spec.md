# watchlist Specification

## Purpose

The user's watchlist in the web app: stars that save a stock in this browser, a Watchlist view
of Markets that shows only those stocks, and the rules that keep it safe when storage is
damaged, missing or changed by another tab. Visual rules are in `docs/design.md`.

## Requirements

### Requirement: Star a stock from the list
Every desktop row and phone card of Markets SHALL show a star button. Pressing it SHALL add the
stock to the watchlist when it is not in it and remove it when it is, without opening the
stock's page.

#### Scenario: Add from a row
- **GIVEN** an empty watchlist and the list at 1280 x 800
- **WHEN** the user presses the star of the `AAPL` row
- **THEN** that star shows as pressed and the "Watchlist" option shows `1`
- **AND** the address is still `/`

#### Scenario: Remove from a row
- **GIVEN** `AAPL` is in the watchlist
- **WHEN** the user presses the star of the `AAPL` row
- **THEN** that star shows as not pressed and the "Watchlist" option shows `0`

#### Scenario: From a phone card
- **GIVEN** an empty watchlist and the list at 375 x 812
- **WHEN** the user taps the star of the `MSFT` card
- **THEN** that star shows as pressed and the page of `MSFT` is not opened

### Requirement: Star a stock from its page
The page of a known stock SHALL show the same star at the end of its title row. The page of an
unknown symbol SHALL show no star; while the stock is not known yet, the title row SHALL keep
the star's place empty.

#### Scenario: Add from the page
- **GIVEN** an empty watchlist and the page of `AAPL`
- **WHEN** the user presses its star
- **THEN** the star shows as pressed
- **WHEN** the user goes back to Markets
- **THEN** the star of the `AAPL` row shows as pressed and the "Watchlist" option shows `1`

#### Scenario: Unknown symbol
- **WHEN** the browser opens `/stocks/NOPE`
- **THEN** no button named "Watch NOPE" is shown

#### Scenario: Stock list still loading
- **GIVEN** `GET /api/stocks` takes 2 seconds to answer and nothing is cached
- **WHEN** the page of `AAPL` opens
- **THEN** no star is shown, and an empty 40 x 40 px place is kept at the end of the title row
- **WHEN** the list arrives
- **THEN** the star of `AAPL` is shown in that place

### Requirement: The star is an accessible toggle
Each star SHALL be a button named "Watch {SYMBOL}" whatever its state, with `aria-pressed`
telling whether the stock is in the watchlist. It SHALL be reached with Tab and toggled with
Enter or Space, with a visible focus outline. Its look SHALL not rely on color alone: filled
when on, outlined when off.

#### Scenario: Name and state
- **GIVEN** `AAPL` is in the watchlist and `MSFT` is not
- **WHEN** the list is shown
- **THEN** the `AAPL` row holds a button named "Watch AAPL" with `aria-pressed="true"`
- **AND** the `MSFT` row holds a button named "Watch MSFT" with `aria-pressed="false"`

#### Scenario: Keyboard
- **GIVEN** focus on the star of the `AAPL` row, with a visible outline, and `AAPL` not in the
  watchlist
- **WHEN** the user presses Space
- **THEN** the star shows as pressed
- **WHEN** the user presses Enter
- **THEN** the star shows as not pressed, and the page of `AAPL` was never opened

### Requirement: Each change is announced
After the user toggles a star, a polite live region SHALL say "{SYMBOL} added to your
watchlist." or "{SYMBOL} removed from your watchlist.", announcing each toggle even when the
same star is pressed again. Changes made in another tab SHALL NOT be announced.

#### Scenario: Added, then removed
- **GIVEN** an empty watchlist
- **WHEN** the user presses the star of `AAPL`
- **THEN** a polite live region reads "AAPL added to your watchlist."
- **WHEN** the user presses it again
- **THEN** the live region reads "AAPL removed from your watchlist."

#### Scenario: Not for another tab's change
- **GIVEN** two pages of the app
- **WHEN** `AAPL` is starred in the first
- **THEN** the second page's live region does not mention `AAPL`

### Requirement: A toggle re-renders only its star and the count
In the All view, toggling a star SHALL re-render only the stars of that stock and the
watchlist count, never the list, other rows or price cells.

#### Scenario: Toggle one star
- **GIVEN** the All view with 20 rows rendered
- **WHEN** the star of `AAPL` is pressed
- **THEN** only the star of `AAPL` and the watchlist count render again
- **AND** the list component, the rows and their price cells do not render again

### Requirement: The watchlist is saved in this browser
The watchlist SHALL be saved in local storage under the key `mini-trading-app:watchlist:v1`
as a JSON object with a `symbols` array, at every change, and read back when the app starts.
Nothing else, and no price, SHALL be stored with it.

#### Scenario: Kept after a reload
- **GIVEN** the user starred `AAPL` and `MSFT`
- **WHEN** the page is reloaded
- **THEN** both stars show as pressed and the "Watchlist" option shows `2`

#### Scenario: What is stored
- **GIVEN** an empty watchlist
- **WHEN** the user stars `AAPL`
- **THEN** `mini-trading-app:watchlist:v1` holds JSON equal to `{"symbols":["AAPL"]}`

### Requirement: Saved data is checked when it is read
What is read from storage SHALL be checked before use. A value that is not JSON, or not an
object with a `symbols` array, SHALL give an empty watchlist. Entries that are not valid
symbols SHALL be dropped, a repeated symbol kept once, and unknown fields ignored. Values under
other keys, such as another version's, SHALL be ignored and left as they are. None of these
SHALL show an error or stop the page.

#### Scenario: Not JSON
- **GIVEN** `mini-trading-app:watchlist:v1` holds `{not json`
- **WHEN** Markets opens
- **THEN** the stock rows are shown with live prices, no star is pressed and the "Watchlist"
  option shows `0`

#### Scenario: Wrong shape
- **GIVEN** `mini-trading-app:watchlist:v1` holds `["AAPL"]`, or `{"symbols":"AAPL"}`
- **WHEN** Markets opens
- **THEN** no star is pressed and the "Watchlist" option shows `0`

#### Scenario: Some entries invalid
- **GIVEN** `mini-trading-app:watchlist:v1` holds
  `{"symbols":["AAPL",42,"aapl","AAPL",null,"MSFT"],"note":"x"}`
- **WHEN** Markets opens
- **THEN** the stars of `AAPL` and `MSFT` show as pressed and the "Watchlist" option shows `2`

#### Scenario: Another version
- **GIVEN** `mini-trading-app:watchlist:v1` is absent and `mini-trading-app:watchlist:v0`
  holds `{"symbols":["AAPL"]}`
- **WHEN** Markets opens
- **THEN** no star is pressed
- **AND** `mini-trading-app:watchlist:v0` still holds `{"symbols":["AAPL"]}`

### Requirement: Works without storage
When local storage cannot be read, or the latest change could not be saved, the watchlist
SHALL keep working in memory until the page is reloaded or closed, and the Watchlist view SHALL
say so in a muted line: "Your watchlist can't be saved in this browser. It lasts until you
reload or close the page." There SHALL be no banner or alert for it.

#### Scenario: Storage blocked
- **GIVEN** the browser throws on every access to `localStorage`
- **WHEN** the user opens Markets and stars `AAPL`
- **THEN** the star shows as pressed and the "Watchlist" option shows `1`
- **WHEN** the user picks "Watchlist"
- **THEN** the `AAPL` row and the note are shown

#### Scenario: Storage full
- **GIVEN** writing to `localStorage` throws a quota error
- **WHEN** the user stars `AAPL` and picks "Watchlist"
- **THEN** the `AAPL` row and the note are shown

#### Scenario: Storage working
- **GIVEN** storage works
- **WHEN** the user stars `AAPL` and picks "Watchlist"
- **THEN** the note is not shown

### Requirement: Other tabs follow
When another tab of the app changes the watchlist, this tab SHALL show the change without a
reload: its stars, the count and the Watchlist view's rows. The new value SHALL be checked as
when it is read at start.

#### Scenario: Starred in another tab
- **GIVEN** two pages of the app showing Markets
- **WHEN** the user stars `AAPL` in the first
- **THEN** within 2 seconds the star of `AAPL` in the second shows as pressed and its
  "Watchlist" option shows `1`

#### Scenario: Cleared in another tab
- **GIVEN** `AAPL` is in the watchlist and the second page shows the Watchlist view
- **WHEN** local storage is cleared in the first page
- **THEN** the second page shows the empty watchlist

#### Scenario: Damaged value from another tab
- **GIVEN** `AAPL` is in the watchlist
- **WHEN** another tab writes `{not json` under `mini-trading-app:watchlist:v1`
- **THEN** this tab shows an empty watchlist without an error

### Requirement: The Watchlist view
Markets SHALL offer "All" and "Watchlist" as a switch above the search box, "Watchlist" with
the watchlist's count. The Watchlist view SHALL show only the watchlist's stocks in the list's
usual layout, and the header SHALL say how many there are. The view SHALL be kept in the
address as `?view=watchlist` (none for All), replacing the current history entry. The
"Watchlist" option's accessible name SHALL hold its count as a separate word, as in "Watchlist 2".

#### Scenario: Switch to the watchlist
- **GIVEN** `AAPL` and `MSFT` are in the watchlist and Markets shows All at `/`
- **WHEN** the user picks "Watchlist"
- **THEN** the rows are `AAPL` and `MSFT` only, the address is `/?view=watchlist`, and the
  header shows `2 stocks in your watchlist`
- **WHEN** the user picks "All"
- **THEN** every stock is shown and the address is `/`

#### Scenario: From the address
- **GIVEN** `AAPL` is in the watchlist
- **WHEN** the browser opens `/?view=watchlist`
- **THEN** "Watchlist" is selected and the only row is `AAPL`
- **WHEN** the page is reloaded
- **THEN** "Watchlist" is still selected

#### Scenario: Unknown view in the address
- **WHEN** the browser opens `/?view=nope`
- **THEN** "All" is selected, every stock is shown and the address is `/`

#### Scenario: Back to the watchlist
- **GIVEN** the Watchlist view with `AAPL` and `MSFT`
- **WHEN** the user opens the page of `MSFT` from its row and presses Back
- **THEN** the Watchlist view is shown at `/?view=watchlist` with the same rows

#### Scenario: Name of the option
- **GIVEN** `AAPL` and `MSFT` are in the watchlist
- **WHEN** Markets is shown
- **THEN** the "Watchlist" option's accessible name is "Watchlist 2"

#### Scenario: Keyboard
- **GIVEN** focus on the selected "All" option
- **WHEN** the user presses the right arrow key
- **THEN** focus and selection move to "Watchlist" and the Watchlist view is shown

### Requirement: Search and sort inside the watchlist
In the Watchlist view, search SHALL match only the watchlist's stocks and, while the watchlist
holds any stock of the list, the header SHALL show the matches against the watchlist's count.
Sort SHALL work as in All. The search text and
the sort SHALL stay as they are when the user switches views.

#### Scenario: Search
- **GIVEN** `AAPL`, `MSFT` and `NVDA` are in the watchlist and the Watchlist view is shown
- **WHEN** the user types `ms`
- **THEN** the only row is `MSFT` and the header shows `1 of 3 stocks in your watchlist`

#### Scenario: No match
- **GIVEN** the Watchlist view with `AAPL` in it
- **WHEN** the user types `zzz`
- **THEN** the list shows "No stocks match “zzz”" and a "Clear search" button

#### Scenario: Sort
- **GIVEN** `AAPL` (Technology) and `JPM` (Financials) are in the watchlist and the Watchlist
  view is shown at 1280 x 800
- **WHEN** the user presses the Sector header twice
- **THEN** the rows are `AAPL` then `JPM`, and the Sector header has `aria-sort="descending"`

#### Scenario: Kept when switching
- **GIVEN** All sorted by sector from Z to A with the search `a`
- **WHEN** the user picks "Watchlist"
- **THEN** the search box still holds `a` and the sort is still sector from Z to A

### Requirement: Only visible watchlist rows are subscribed
The Watchlist view SHALL follow the list's subscription rules on its own rows: the list keeps
subscribed only its visible rows plus one screen above and below, and nothing for stocks that
are not shown.

#### Scenario: Switching subscribes the watchlist
- **GIVEN** 151 stocks, `AAPL`, `MSFT` and `ZTS` in the watchlist, a `live` connection and
  All scrolled to the top
- **WHEN** the user picks "Watchlist"
- **THEN** within 150 ms the symbols subscribed for the list are exactly `AAPL`, `MSFT` and `ZTS`

#### Scenario: A long watchlist
- **GIVEN** 200 stocks in the watchlist and a viewport where 12 rows are visible
- **WHEN** the Watchlist view is shown scrolled to the top
- **THEN** the symbols subscribed for the list are those of its first 24 rows

### Requirement: Empty watchlist
When the watchlist holds none of the list's stocks, the Watchlist view SHALL show "Your
watchlist is empty", "Press the star next to a stock to add it here." and a "Show all stocks"
button that switches to All, whatever the search text, with the header `0 stocks in your
watchlist`.

#### Scenario: Nothing saved
- **GIVEN** an empty watchlist
- **WHEN** the user picks "Watchlist"
- **THEN** "Your watchlist is empty" and "Press the star next to a stock to add it here." are
  shown, and the header shows `0 stocks in your watchlist`
- **WHEN** the user presses "Show all stocks"
- **THEN** "All" is selected, every stock is shown and the address is `/`

#### Scenario: Nothing saved, with search text
- **GIVEN** an empty watchlist and the Watchlist view
- **WHEN** the user types `zzz`
- **THEN** "Your watchlist is empty" is still shown, not "No stocks match", and the header shows
  `0 stocks in your watchlist`

### Requirement: Removing in the Watchlist view
In the Watchlist view, pressing a row's star SHALL remove the row at once. If the star had
focus, focus SHALL move to the star of the row now in its place, or of the row above when it
was the last row. When no row is left, focus SHALL move to "Show all stocks" if the watchlist is
empty, or to "Clear search" if the search matches none of the stocks still in it.

#### Scenario: A middle row
- **GIVEN** the Watchlist view with `AAPL`, `MSFT` and `NVDA`, focus on the star of `MSFT`
- **WHEN** the user presses Enter
- **THEN** the rows are `AAPL` and `NVDA`, focus is on the star of `NVDA`, and the header shows
  `2 stocks in your watchlist`

#### Scenario: The last row
- **GIVEN** the Watchlist view with `AAPL`, `MSFT` and `NVDA`, focus on the star of `NVDA`
- **WHEN** the user presses Enter
- **THEN** the rows are `AAPL` and `MSFT` and focus is on the star of `MSFT`

#### Scenario: The only row
- **GIVEN** the Watchlist view with `AAPL` only, focus on its star
- **WHEN** the user presses Enter
- **THEN** the empty watchlist is shown and focus is on "Show all stocks"

#### Scenario: The last match of a search
- **GIVEN** the Watchlist view with `AAPL`, `MSFT` and `NVDA`, the search `ms` showing only
  `MSFT`, and focus on its star
- **WHEN** the user presses Enter
- **THEN** the list shows "No stocks match “ms”", focus is on "Clear search", and the header
  shows `0 of 2 stocks in your watchlist`

### Requirement: Saved stocks the list does not hold
A saved symbol that the stock list does not hold SHALL be left out of the Watchlist view and the
count, and SHALL stay saved, so that it shows again when the list holds it.

#### Scenario: Hidden and kept
- **GIVEN** `mini-trading-app:watchlist:v1` holds `{"symbols":["AAPL","ZZZZ"]}` and the list
  has no `ZZZZ`
- **WHEN** the user opens `/?view=watchlist`
- **THEN** the only row is `AAPL` and the "Watchlist" option shows `1`
- **WHEN** the user stars `MSFT`
- **THEN** the stored `symbols` are `AAPL`, `ZZZZ` and `MSFT`

#### Scenario: Back in the list
- **GIVEN** a saved symbol that the cached list does not hold
- **WHEN** the list fetched from the server holds it
- **THEN** it is shown in the Watchlist view and counted

#### Scenario: Outside the chosen stock count
- **GIVEN** the watchlist holds `AAPL` and the generated stock that is 5,000th in the universe
- **WHEN** the user opens `/?view=watchlist&stocks=1000`
- **THEN** the only row is `AAPL` and the "Watchlist" option shows `1`
- **AND** the stored `symbols` still hold both
- **WHEN** the user picks `5,000` in "Stocks"
- **THEN** both rows are shown and the "Watchlist" option shows `2`

### Requirement: Watchlist layout and accessibility
On a phone the stars and both view options SHALL take taps over an area at least 40 px high,
and the Watchlist view SHALL keep the list's fixed row heights without sideways scrolling.
Markets in both views, the empty watchlist and the stock page with its star SHALL have no
serious or critical axe violations at 1280 x 800 and 375 x 812.

#### Scenario: Phone
- **GIVEN** a 375 x 812 viewport and the Watchlist view with 3 stocks
- **WHEN** it is shown
- **THEN** every card is 68 px high and the page is not wider than the viewport
- **AND** each star and both view options take taps over an area at least 40 px high

#### Scenario: Tab order
- **GIVEN** Markets at 1280 x 800
- **WHEN** the user presses Tab from the top of the page
- **THEN** focus reaches the selected view option before the search box, and each row's star
  right after that row's link, each with a visible outline

#### Scenario: Axe
- **WHEN** axe runs on the Watchlist view with stocks, the empty watchlist and the stock page
  with its star, at both sizes
- **THEN** it reports no violation of serious or critical impact
