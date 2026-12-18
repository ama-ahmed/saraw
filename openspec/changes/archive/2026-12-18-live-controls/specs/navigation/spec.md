# Spec Delta

## ADDED Requirements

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
