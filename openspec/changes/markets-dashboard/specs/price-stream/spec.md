# Spec Delta

## ADDED Requirements

### Requirement: Day fields in quotes
Every quote in `snapshot` and `quotes` SHALL carry `low` and `high`, the stock's lowest and
highest price since the server started (the reference price included), and `volume`, the shares
traded since the server started. A quote in a `snapshot` SHALL also carry `spark`: 32 prices
over the day, oldest first, the last one equal to the quote's `price`.

#### Scenario: Fields present
- **WHEN** a client subscribes to `AAPL`
- **THEN** the snapshot's quote has `low` ≤ `price` ≤ `high`, a whole `volume` of 0 or more,
  and a `spark` of 32 prices whose last one equals `price`

#### Scenario: Volume never goes down
- **GIVEN** a client subscribed to `NVDA` for 5 seconds
- **WHEN** it compares the `volume` of consecutive `NVDA` quotes
- **THEN** each is at least the one before

#### Scenario: Low and high follow the price
- **GIVEN** quotes of one symbol over 10 seconds
- **THEN** each quote's `low` is at most every earlier `price` and its `high` at least every
  earlier `price`

### Requirement: Market summary
A connection whose `config` sets `summary` to N from 1 to 20,000 SHALL receive a `summary`
message within 1 second and then about once per second, over the first N stocks of the
universe: per sector the count, advancing, declining and average change % (sorted by average
change, high to low); up to 3 top gainers and losers by change %; up to 5 most active by volume
with their average volume. `summary` 0 SHALL stop them, and none SHALL be sent while paused.

#### Scenario: Summary on
- **WHEN** a client sends `config` with tick rate 10 and `summary` 151
- **THEN** within 1 second it receives a `summary` with `count` 151 whose sectors' counts add
  up to 151
- **AND** during the next 3 seconds it receives 2 to 4 more

#### Scenario: Matches the prices
- **GIVEN** a `summary` with `count` 151
- **WHEN** compared with a `snapshot` of the same 151 stocks from the same simulator step
- **THEN** each sector's advancing and declining counts and average change % match the quotes,
  and the first gainer has the highest `changePercent`

#### Scenario: Off and paused
- **GIVEN** a client receiving `summary` messages
- **WHEN** it sends `config` with tick rate 10 and `summary` 0, or with `paused` true
- **THEN** after that `config` is handled, no `summary` arrives

#### Scenario: Unusable value
- **WHEN** a client sends `config` with tick rate 10 and `summary` 20001
- **THEN** it receives `invalid_message` and no setting changes

### Requirement: Rank by volume
`rankBy` SHALL also accept `"volume"`: the `rank` then orders the stocks by `volume`, low to
high, ties in symbol order.

#### Scenario: Volume rank
- **WHEN** a client sends `config` with tick rate 10, `rankBy` `"volume"` and `rankCount` 151
- **THEN** within 1 second it receives a `rank` with `by` `"volume"` whose symbols are in
  non-decreasing order of the `volume` their quotes carry in the same simulator step
