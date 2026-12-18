# Tasks

## 1. Docs

- [x] 1.1 `docs/design.md`: rewrite the Stock page section for the desk layout (header, range
  cards, chart heading and marks, price panel, live ticks, phone).
- [x] 1.2 Decision note 0023: keep Lightweight Charts, not the full TradingView library.

## 2. Frontend

- [x] 2.1 Page layout and the one-line header; the two-column grid and the phone order.
- [x] 2.2 Range cards: a tablist replacing `RangeTabs`, the four history queries, returns and
  low/high that follow the live price. Unit tests.
- [x] 2.3 Chart: heading, line colour by the range's change, high and low markers, previous
  close line on 1D. Unit tests.
- [x] 2.4 Price panel: day range, volume against the average, previous close, market cap. Unit
  tests.
- [x] 2.5 Live ticks: the last nine updates, newest first, with time, direction, price and
  change. Unit tests.

## 3. Tests

- [x] 3.1 e2e for the added and changed scenarios; update the range tab and layout tests; `@ui`
  screenshots and axe at 1280 x 800 and 375 x 812. Full `pnpm e2e`, `pnpm e2e:perf`, build size,
  `pnpm check`.

## 4. Wrap-up

- [ ] 4.1 README lines, Session 11 log, archive.
