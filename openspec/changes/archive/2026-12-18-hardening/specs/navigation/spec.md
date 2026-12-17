# Spec Delta

## ADDED Requirements

### Requirement: A screen that fails to render shows an error, not a blank page
A render error on any screen that no inner area catches (the list and the chart keep their own)
SHALL replace the screen with a "Something went wrong" screen holding a "Reload page" button and
a "Go to Markets" link, with the tab title "Something went wrong – Mini Trading App". Moving to
another address SHALL show that address's screen again. The price connection SHALL stay open.

#### Scenario: Error on the stock page
- **GIVEN** rendering the stock page's title row throws
- **WHEN** the browser opens `/stocks/AAPL`
- **THEN** a heading "Something went wrong", a "Reload page" button and a "Go to Markets" link
  are shown, and the tab title is "Something went wrong – Mini Trading App"
- **AND** the price connection is still open

#### Scenario: Leaving the failed screen
- **GIVEN** the "Something went wrong" screen shown for `/stocks/AAPL`
- **WHEN** the user follows "Go to Markets"
- **THEN** the Markets screen is shown at `/` with its list

#### Scenario: Reload page
- **GIVEN** the "Something went wrong" screen
- **WHEN** the user presses "Reload page"
- **THEN** the browser reloads the current address

#### Scenario: Inner areas keep their own errors
- **GIVEN** rendering a row of the list throws
- **WHEN** Markets is shown
- **THEN** the list area shows its own error with "Try again", and the "Something went wrong"
  screen is not shown

#### Scenario: Keyboard and screen reader
- **WHEN** the "Something went wrong" screen replaces a screen after a navigation inside the app
- **THEN** focus is on its heading, and both controls are reachable with the keyboard with a
  visible focus outline
