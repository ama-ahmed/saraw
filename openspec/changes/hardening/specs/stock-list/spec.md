# Spec Delta

## ADDED Requirements

### Requirement: A card keeps its layout when prices arrive
On a phone, the space a card gives its symbol and company name SHALL NOT change when the card's
first price arrives or when a price gets longer or shorter; the price column keeps its width.

#### Scenario: First price
- **GIVEN** a 375 x 812 viewport, Markets shown and prices held back, so the card of `BRK.B`
  shows `—` for its price
- **WHEN** the first price of `BRK.B` arrives and is shown
- **THEN** the width of the card's company name is the same as before, within 1 px

#### Scenario: Longer price
- **GIVEN** a 375 x 812 viewport and the card of a stock whose price is `$9.99`
- **WHEN** its price becomes `$1,234.56`
- **THEN** the width of the card's company name is the same as before, within 1 px

### Requirement: Empty states have a visible outline
The outline of the list's empty states (no search match, and the empty watchlist) SHALL contrast
with the background behind it at a ratio of at least 3:1.

#### Scenario: No match
- **GIVEN** the search `zzz` matched nothing
- **WHEN** the empty state is shown at 1280 x 800 and at 375 x 812
- **THEN** its border's color has a contrast ratio of at least 3:1 with the page background
  behind it

#### Scenario: Empty watchlist
- **GIVEN** nothing saved in the watchlist
- **WHEN** the Watchlist view is shown
- **THEN** its empty state's border has a contrast ratio of at least 3:1 with the page
  background behind it
