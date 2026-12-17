# Spec Delta

## MODIFIED Requirements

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
