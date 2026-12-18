# Tasks

Owners: **Contract** = `docs/api/`, `docs/decisions/` and this change's files. **Backend** =
`apps/server/` only. **Frontend** = `apps/web/` only. **Tests** = test files and `e2e/` only.
Lighter run (user's choice): one builder per app in parallel, then tests, then one review round.
No package is installed. Never use ports 5173 or 8080. If the contract renames a field, the
contract wins.

## 1. Contract

- [x] 1.1 `docs/api/socket.md`: `config`'s optional `rankBy` and `rankCount` (types, ranges,
  defaults, all-or-nothing, unusable values); the `rank` message (fields, ascending order, ties,
  values as a quote carries them, timing like `breadth`, paused, slow client, late messages);
  the messages table, limits table and "After a disconnect". Add
  `examples/socket/client/config-rank.json` and `examples/socket/server/rank.json`. Verify:
  additions only; each example follows every documented constraint.
- [x] 1.2 Decision 0021 with the `decision-record` skill (design decision 1), added to the index;
  a "Revisited" line in 0004 (price sorting now built, server-side).

## 2. Backend

- [ ] 2.1 `Simulator.rank(by, n)`: the first n symbols in ascending order of the quote value,
  ties in symbol order; memoized per `(by, n)` until the next step. Verify: unit tests for order,
  ties, each key, and that two calls in one step sort once.
- [ ] 2.2 Connection: parse `rankBy`/`rankCount` with the other `config` fields; a rank timer
  like breadth's (first within 1 s, then every 1,000 ms, restarted when `rankBy` or `rankCount`
  changes, stopped at 0 or while paused, slow clients skipped, released on `dispose`). Verify:
  tests for every scenario of `price-stream` "Rank of the stocks"; the example lists in
  `protocol.test.ts`, `socket.test.ts` and `examples.test.ts` include the new examples.

## 3. Frontend

- [ ] 3.1 Market client: `rankBy`/`rankCount` in the stream settings, the `rank` schema, a
  latest-rank store read with `useSyncExternalStore`, late or other-key ranks ignored. Verify:
  tests for every scenario of `live-quotes` "Rank settings" and "Latest rank"; the example
  tests decode `rank.json` and accept `config-rank.json`.
- [ ] 3.2 Sort keys `price`, `change`, `changePercent`: header buttons (numeric first press high
  to low), phone select options, `isSort` for the kept view, rows built from the latest rank
  (filtered by search and watchlist, reversed for high to low, unranked stocks after in symbol
  order, previous order kept until a rank arrives), `rankCount` set to the list size for a price
  sort and 0 otherwise and on unmount. Verify: component tests for every scenario of the
  `stock-list` "Sort" requirement with the fake socket.

## 4. Tests

- [ ] 4.1 e2e: sort by Price on desktop and Change % on a phone against the real server; rows
  follow the rank within 2 s; axe has no serious violations with a price sort on.
- [ ] 4.2 `pnpm e2e:perf` still passes with a price sort on at 5,000 stocks (p95 under 8 ms).

## 5. Wrap-up

- [ ] 5.1 README (features, decisions table), Session log in `docs/ai-workflow.md`, archive.
