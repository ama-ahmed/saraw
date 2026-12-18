# Tasks

## 1. Contract

- [x] 1.1 `docs/api/rest.md`: `GET /api/stocks/{symbol}` (body, `ranges`, errors, cache header,
  CORS) and the example `docs/api/examples/rest/get-api-stocks-symbol.json`.
- [x] 1.2 Decision note 0024: the one-stock endpoint, against "selected history only" and
  "keep as is".

## 2. Server

- [ ] 2.1 Protocol type and the route; `ranges` built with the history function at one moment;
  `Cache-Control`; 404 as the history endpoint. Tests for every "One stock endpoint" scenario,
  and the contract example check.

## 3. Web

- [ ] 3.1 Protocol type and check for the summary; `summaryQuery`.
- [ ] 3.2 Stock page: facts from the summary with cached-list facts first; no list request;
  not found from 404s; "Stock unavailable".
- [ ] 3.3 Range cards from the summary (selected card from its history); only the selected
  history on open.
- [ ] 3.4 Unit tests for the changed and added scenarios.

## 4. Tests

- [ ] 4.1 e2e: two calls on open, a card pick loads its history, facts from Markets at once,
  summary errors; update the stock page tests that relied on the list or on four histories.
  Full `pnpm check`, `pnpm e2e`, `pnpm e2e:perf`, `pnpm e2e:smoke`, build size.

## 5. Wrap-up

- [ ] 5.1 `docs/design.md` (Stock page states), README, Session 12 log, archive.
