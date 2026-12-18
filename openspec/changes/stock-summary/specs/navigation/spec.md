## REMOVED Requirements

### Requirement: The stock count follows the user between screens
**Reason**: The stock page no longer looks its stock up in a stock list: the server knows every
stock of the universe (`GET /api/stocks/{symbol}`), so a stock outside the address's count is
no longer "not found".
**Migration**: See "The stock count carries over between screens".

## ADDED Requirements

### Requirement: The stock count carries over between screens
When Markets shows a stock count other than the default, links from Markets to a stock's page,
and from that page back to Markets, SHALL carry the same `stocks` parameter. A stock's page SHALL
show any stock the server knows, whatever the count in the address.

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
- **THEN** the page shows that stock's name, and its "Markets" link goes to `/`
