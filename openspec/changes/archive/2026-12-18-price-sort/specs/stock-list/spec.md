# Spec Delta

## MODIFIED Requirements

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
