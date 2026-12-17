# market-simulation Specification

## Purpose

Gives the app a believable, always-moving market without a real data feed: a fixed universe of
realistic stocks whose prices are simulated, plus a larger universe for stress testing.

## Requirements

### Requirement: Realistic default universe
By default the server SHALL offer about 150 real-world stocks. Each stock SHALL have an
upper-case symbol, a company name, a sector and a positive reference price. No symbol SHALL
appear twice.

#### Scenario: Server starts with the default universe
- **GIVEN** `STOCK_COUNT` is not set
- **WHEN** the server starts
- **THEN** the universe holds between 140 and 160 stocks
- **AND** every symbol is unique, upper-case and matches the documented symbol format
- **AND** every stock has a non-empty name, a non-empty sector and a reference price above 0

### Requirement: Stress universe
The server SHALL accept a stock count from 1 to 5,000 in `STOCK_COUNT`. The real stocks come
first; any count above the default universe SHALL be filled with generated stocks whose
symbols never collide with real ones and are identical on every start.

#### Scenario: Stress size
- **GIVEN** `STOCK_COUNT=5000`
- **WHEN** the server starts
- **THEN** the universe holds exactly 5,000 stocks with unique symbols
- **AND** the default universe's stocks are among them, unchanged

#### Scenario: Generated stocks are stable across restarts
- **GIVEN** `STOCK_COUNT=5000`
- **WHEN** the server is started twice
- **THEN** both runs have the same symbols, names, sectors and reference prices in the same order

#### Scenario: Smaller universe
- **GIVEN** `STOCK_COUNT=20`
- **WHEN** the server starts
- **THEN** the universe holds the first 20 stocks of the default universe

#### Scenario: Invalid stock count
- **GIVEN** `STOCK_COUNT` is `0`, `5001` or `abc`
- **WHEN** the server starts
- **THEN** it does not start and prints a message naming the allowed range 1 to 5,000

### Requirement: Prices move in small random steps
While the server runs, prices SHALL change over time in small random steps, independently of
whether any client is connected. For a price of $1.00 or more, a single step SHALL NOT move
the simulator's unrounded price by more than 0.1% of its previous value. Prices sent to clients
SHALL have at most two decimals.

#### Scenario: Step size is bounded
- **GIVEN** a seeded random source
- **WHEN** the simulator advances 10,000 steps
- **THEN** no step changes an unrounded price of $1.00 or more by more than 0.1% of its
  previous value
- **AND** every price read for sending has at most two decimals

#### Scenario: One minute stays close to the start
- **GIVEN** a seeded random source and the default universe
- **WHEN** the simulator advances one simulated minute at its normal step rate
- **THEN** no price ends more than 3% away from where it started

#### Scenario: Prices move without clients
- **GIVEN** the server is running with no client connected
- **WHEN** one second passes
- **THEN** at least one stock's price has changed

### Requirement: Price floor
A simulated price SHALL never be below $0.01.

#### Scenario: Downward pressure stops at the floor
- **GIVEN** a random source that always pushes prices down
- **WHEN** the simulator advances until a price would fall below $0.01
- **THEN** that price stays at $0.01 or above

### Requirement: Change against the reference price
Each quote SHALL carry its change against the stock's reference price (the simulated previous
close, fixed when the server starts), as an absolute amount and as a percentage.

#### Scenario: Change values
- **GIVEN** a stock with reference price 200.00
- **WHEN** its price is 203.00
- **THEN** its quote has change 3.00 and change percent 1.5
- **WHEN** its price is 197.00
- **THEN** its quote has change -3.00 and change percent -1.5
