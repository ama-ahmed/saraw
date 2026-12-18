# Spec Delta

## MODIFIED Requirements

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
