# Spec Delta

## ADDED Requirements

### Requirement: Changing the range keeps the rest of the address
Picking a range SHALL change only the `range` parameter of the address: every other parameter,
its order and its encoding SHALL stay exactly as they were.

#### Scenario: Other parameters kept as written
- **GIVEN** the page opened at `/stocks/AAPL?note=a%20b&range=1D&x=1`
- **WHEN** the user picks 1W
- **THEN** the address is `/stocks/AAPL?note=a%20b&range=1W&x=1`

#### Scenario: No range yet
- **GIVEN** the page opened at `/stocks/AAPL?note=a%20b`
- **WHEN** the user picks 1M
- **THEN** the address is `/stocks/AAPL?note=a%20b&range=1M`

#### Scenario: Unknown range removed without touching the rest
- **WHEN** the browser opens `/stocks/AAPL?note=a%20b&range=5Y`
- **THEN** the 1D tab is selected and the address is `/stocks/AAPL?note=a%20b`

### Requirement: The chart credit is shown with the chart
The "Chart by TradingView" credit SHALL be shown only while a chart is drawn: not while the
chart's code or the history loads, and not in the chart's error states.

#### Scenario: While the chart's code loads
- **GIVEN** the file holding the chart library takes 2 seconds to download
- **WHEN** the page of `AAPL` opens
- **THEN** the credit is not shown
- **WHEN** the chart is drawn
- **THEN** the credit "Chart by TradingView" is shown under the chart

#### Scenario: History failed
- **GIVEN** `GET /api/stocks/AAPL/history?range=1D` answers `500`
- **WHEN** the page of `AAPL` shows "Couldn't load the price history"
- **THEN** the credit is not shown
