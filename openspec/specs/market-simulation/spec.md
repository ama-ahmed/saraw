# market-simulation Specification

## Purpose

Gives the app a believable, always-moving market without a real data feed: a fixed universe of
realistic stocks whose prices are simulated, plus a larger universe for stress testing.

## Requirements

### Requirement: Realistic default universe
By default the server's stock list SHALL hold about 150 real-world stocks: the first stocks of
the universe. Each stock SHALL have an upper-case symbol, a company name, a sector and a
positive reference price. No symbol SHALL appear twice.

#### Scenario: Server starts with the default universe
- **GIVEN** `STOCK_COUNT` is not set
- **WHEN** the server starts
- **THEN** its default stock list holds between 140 and 160 stocks, all real names
- **AND** every symbol is unique, upper-case and matches the documented symbol format
- **AND** every stock has a non-empty name, a non-empty sector and a reference price above 0

### Requirement: Stress universe
The server SHALL always simulate a universe of 20,000 stocks: the real stocks first, then
generated stocks whose symbols never collide with real ones and are identical on every start.
Stock *k* SHALL be the same whatever list size a client asks for. `STOCK_COUNT` SHALL set the
size of the default list, from 1 to 20,000.

#### Scenario: Stress size
- **WHEN** the server starts, whatever `STOCK_COUNT` is
- **THEN** the universe holds exactly 20,000 stocks with unique symbols
- **AND** the default universe's stocks are its first stocks, unchanged

#### Scenario: Generated stocks are stable across restarts
- **WHEN** the server is started twice
- **THEN** both runs have the same 20,000 symbols, names, sectors and reference prices in the
  same order

#### Scenario: Smaller universe
- **GIVEN** `STOCK_COUNT=20`
- **WHEN** the server starts
- **THEN** its default stock list holds the first 20 stocks of the universe
- **AND** the universe still holds 20,000 stocks

#### Scenario: Invalid stock count
- **GIVEN** `STOCK_COUNT` is `0`, `20001` or `abc`
- **WHEN** the server starts
- **THEN** it does not start and prints a message naming the allowed range 1 to 20,000

### Requirement: Prices move in small random steps
While the server runs, prices SHALL change over time in small random steps, independently of
whether any client is connected. Every stock SHALL take a step at each simulator step. For a
price of $1.00 or more, a single step SHALL NOT move the simulator's unrounded price by more
than 0.1% of its previous value. Prices sent to clients SHALL have at most two decimals.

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

#### Scenario: Most prices change at every step
- **GIVEN** a seeded random source and the real stocks
- **WHEN** the simulator advances one step
- **THEN** at least 40% of the real stocks have a new price in cents

#### Scenario: Volatility per second is unchanged
- **GIVEN** a seeded random source and the real stocks
- **WHEN** the simulator advances 10 simulated minutes at its normal step rate
- **THEN** the standard deviation of the one-second relative changes of the unrounded prices is
  between 0.05% and 0.10% (about 0.07% before this change)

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

### Requirement: Simulation cost at 20,000 stocks
Simulating the 20,000-stock universe at its normal step rate SHALL use less than 15% of one CPU
core on the developer's machine, measured on the production build.

#### Scenario: CPU at 20,000 stocks
- **GIVEN** the server's production build running with no client
- **WHEN** its CPU time is measured over 10 seconds
- **THEN** it used less than 1.5 seconds of CPU time

### Requirement: Volume builds up through the session
Each stock's volume SHALL start at 0 when the server starts and grow at every step, by about its
average daily volume spread over a 6.5 hour session, more when its price moves more. Over one
simulated minute the total volume of the 151 real stocks SHALL be between 0.5 and 5 times
their average volumes × (1 / 390).

#### Scenario: Grows
- **GIVEN** a simulator with a fixed seed
- **WHEN** it runs 600 steps
- **THEN** every stock's volume is above 0 and never went down

#### Scenario: Movers trade more
- **GIVEN** two stocks with the same average volume, one moved 10 times more than the other
  over 600 seeded steps
- **THEN** the one that moved more has the higher volume

### Requirement: Session low and high
The simulator SHALL keep each stock's lowest and highest cent price since it started, starting
at the reference price.

#### Scenario: Bounds hold
- **GIVEN** a simulator with a fixed seed
- **WHEN** it runs 600 steps
- **THEN** every stock's low ≤ its price ≤ its high, and low ≤ reference ≤ high

### Requirement: Simulation cost with the summary
With 20,000 stocks, the server SHALL keep its CPU use under the existing limit (15 % of one core
with no client) and SHALL compute one `summary` over 20,000 stocks in under 10 ms.

#### Scenario: Summary cost
- **GIVEN** the 20,000-stock universe
- **WHEN** a summary over 20,000 stocks is computed 20 times
- **THEN** the average time is under 10 ms
