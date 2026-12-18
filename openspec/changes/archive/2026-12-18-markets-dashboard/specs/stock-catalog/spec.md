# Spec Delta

## ADDED Requirements

### Requirement: Market cap and average volume
Each stock of `GET /api/stocks` SHALL carry `marketCap` (US dollars, a whole number above 0) and
`averageVolume` (shares per day, a whole number above 0). They SHALL be the same for a stock in
every list size and for the whole server run.

#### Scenario: Fields present
- **WHEN** a client requests `GET /api/stocks?count=151`
- **THEN** every stock has a whole `marketCap` and `averageVolume` above 0
- **AND** `AAPL`'s `marketCap` is above 1,000,000,000,000

#### Scenario: Same in every size
- **WHEN** a client requests `count=151` and `count=20000`
- **THEN** each of the first 151 stocks has the same `marketCap` and `averageVolume` in both
