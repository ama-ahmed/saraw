# Spec Delta

## REMOVED Requirements

### Requirement: Market breadth pills
**Reason**: Replaced by the breadth gauge of the summary strip (`stock-list`, "Summary strip"),
which shows the same counts from the same `breadth` messages.
**Migration**: The client still sends `breadth` with the list size on Markets and 0 elsewhere;
only where the counts are drawn changes.

## MODIFIED Requirements

### Requirement: Toolbar on a phone
At 375 x 812 every toolbar control and the readout SHALL be visible without horizontal
scrolling, each control SHALL have a touch target of at least 40 px in height, and the Markets
screen SHALL have no serious or critical axe violation.

#### Scenario: Phone toolbar
- **GIVEN** a 375 x 812 viewport
- **WHEN** Markets is shown
- **THEN** search, sort, Sector, Stocks, Pause, Rows per tick, Updates per second, the readout
  and the breadth gauge are visible, and the page does not scroll horizontally
- **AND** axe reports no serious or critical violation

#### Scenario: Desktop toolbar
- **GIVEN** a 1280 x 800 viewport
- **WHEN** Markets is shown
- **THEN** axe reports no serious or critical violation and every control has an accessible name
