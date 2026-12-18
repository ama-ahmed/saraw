# Spec Delta

## REMOVED Requirements

### Requirement: Market breadth pills
**Reason**: Replaced by the breadth gauge of the summary strip (`stock-list`, "Summary strip"),
which shows the same counts from the same `breadth` messages.
**Migration**: The client still sends `breadth` with the list size on Markets and 0 elsewhere;
only where the counts are drawn changes.

## ADDED Requirements

### Requirement: Stream settings panel
The Stocks, Rows per tick and Updates per second controls SHALL be in a panel that slides in
from the right, opened by a "Stream settings" button in the Markets header whose label shows the
current values. Pause and the stats readout SHALL stay in the header. Each change in the panel
SHALL apply at once, as the controls did in the toolbar. The panel SHALL be modal, close with
Escape, its close button or a click outside, and return focus to the button.

#### Scenario: Open and change
- **GIVEN** Markets with 151 stocks at 10 updates per second and 20 % rows per tick
- **WHEN** the user presses "Stream settings"
- **THEN** a panel named "Stream settings" opens with focus inside it, showing Stocks 151,
  Rows per tick 20 % and Updates per second 10
- **WHEN** the user picks 60 updates per second
- **THEN** a `config` with tick rate 60 is sent at once and the button's label shows `60/s`

#### Scenario: Close
- **GIVEN** the panel is open
- **WHEN** the user presses Escape
- **THEN** the panel closes and focus is on "Stream settings"

#### Scenario: Prices keep moving
- **GIVEN** the panel is open and the connection is `live`
- **WHEN** 2 seconds pass
- **THEN** the stats readout shows messages/s above 0

#### Scenario: Phone
- **GIVEN** a 375 x 812 viewport
- **WHEN** the user opens the panel
- **THEN** it covers the screen's width, every option has a touch target at least 40 px high,
  and nothing scrolls sideways

## MODIFIED Requirements

### Requirement: Toolbar on a phone
At 375 x 812 every header and filter control and the readout SHALL be visible without horizontal
scrolling, each control SHALL have a touch target of at least 40 px in height, and the Markets
screen SHALL have no serious or critical axe violation.

#### Scenario: Phone toolbar
- **GIVEN** a 375 x 812 viewport
- **WHEN** Markets is shown
- **THEN** search, sort, Sector, Stream settings, Pause, the readout and the breadth gauge are
  visible, and the page does not scroll horizontally
- **AND** axe reports no serious or critical violation

#### Scenario: Desktop toolbar
- **GIVEN** a 1280 x 800 viewport
- **WHEN** Markets is shown
- **THEN** axe reports no serious or critical violation and every control has an accessible name
