# 0004. Build a lean stock list instead of using tablecn's data grid

Status: accepted · Date: 2026-12-17

## Context
The list shows about 150 stocks (up to 5,000 in stress mode). It is read-only, prices
update up to 60 times a second, and it must work on a phone. tablecn's data grid
(github.com/sadmann7/tablecn, MIT, installed by copying it in through shadcn) was a strong
candidate: a read-only mode, `updateCells()` that redraws only changed cells, virtual
scrolling, keyboard navigation and screen-reader support, and a live stock-quote demo.

## Options
- A. Copy tablecn's data grid into the repo.
- B. Our own list: TanStack Virtual + shadcn/ui, each price cell listening to its own symbol.

## Decision
B, borrowing tablecn's techniques: update only changed cells, at most one render per frame,
the price flash, and the tick-rate controls.

## Trade-offs
| | A. tablecn data grid | B. Our lean list |
|---|---|---|
| Code we'd own | ~13,800 lines in 16 files, plus 14 shadcn components | A few hundred lines (to confirm once built) |
| How much we'd use | Read-only display, virtual scroll, `updateCells`. Editors, paste, right-click menu and column menus unused | All of it |
| On a phone | Spreadsheet that scrolls sideways | Table on desktop, cards on phone |
| Sort, search, column menus | Built in | We build sort and search (small) |
| Keyboard and screen reader | Built in and already tested | We build and test them |
| Bundle size and memory | Heavier; tablecn's own benchmark shows a slower first render and more memory than react-data-grid | The whole first download with the list is 176 KB gzipped (see Evidence); not measured against tablecn |
| Time to first version | Faster | Slower |
| Maintenance | Code we didn't write; upstream fixes merged by hand | Every line explainable |

What we give up: ready-made sort and filter menus, and keyboard and accessibility work that
tablecn has already tested. We take that work on ourselves and cover it with tests.

## When to revisit
Revisited 2026-12-18 by 0021: sorting by Price, Change and Change % is built, ranked by the
server, without a grid library.

If the product needs spreadsheet features: editable cells, column reordering, sorting by
several columns, or a desktop screener with 10k+ rows. Then tablecn's grid or a grid
library such as AG Grid.

## Evidence
- tablecn file sizes: counted from the repo on 2026-12-17.
- tablecn `benchmarks/data-grid/results.md`.
- The user measured tablecn at 110-120 FPS with 5,000 rows and 60 ticks/s on a 120 Hz Mac;
  our list must match it (see 0009).
- Measured with the stock list (2026-12-17, `e2e/perf/size.spec.ts`): the first JavaScript
  download is 176 KB gzipped (budget 200 KB), including React, React Query and its persister,
  Base UI and the market layer. The page before the list was 94 KB.
