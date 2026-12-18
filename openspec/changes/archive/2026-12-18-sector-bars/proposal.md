# Proposal: sector bars in a fixed A-to-Z order

## Why

The "Sectors today" tiles of the Markets dashboard only fit about 7 of the 11 sectors at
1,360 px, so the rest scroll out of sight, and they re-order whenever the averages change, so a
sector is never in the same place twice. The user compared five designs on the design canvas
("Stock list design options", board "Sector section · 5 other designs") and chose S2, the
diverging bars, with one change: the sectors stay in name order and never move.

## What Changes

- **Sectors today becomes a list of diverging bars**: one row per sector, A to Z, in three columns
  from 1,280 px, two from 1,024 px and one on a phone (names wrap to two lines there). Each row: the full sector name, a bar from a centre line (right
  and green for up, left and red for down, its length scaled to the largest average shown), the
  signed average change % and the ▲ up / ▼ down counts.
- **Fixed order**: rows are sorted by sector name and never move when the figures change; only
  the bars, numbers and counts update. The server's `summary` keeps its own order (best first);
  the app re-sorts it. No contract change.
- **Pressing a row** filters the table to that sector and marks the row pressed; pressing it
  again clears the filter, as the tiles did.
- All 11 sectors fit with no sideways scroll (about 100 px high at 1,280 px, a little less than the tiles).

## Capabilities

### Modified Capabilities
- `stock-list`: "Sectors today" (rows, order, bars) and the phone touch targets list.

## Impact

- Web only: `apps/web/src/screens/SectorTiles.tsx` (replaced by the bars), its unit tests,
  `docs/design.md` (the Sectors today section), e2e and `@ui` tests that look at tiles.
- No server, contract or package change.
