# Spec Delta

## ADDED Requirements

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
