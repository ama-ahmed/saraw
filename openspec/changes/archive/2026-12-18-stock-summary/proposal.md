# Proposal: one call for a stock's details and range figures

## Why

Opening a stock page makes five calls: the whole stock list (`GET /api/stocks?count=151`, about
3 KB gzipped) only to read one stock's name, sector, market cap and average volume, and the
histories of all four ranges (about 48 KB gzipped), three of which only feed the range cards'
figures. The user noticed both in the network panel and asked for fewer calls: the page should
not need the list, and should not load ranges the user has not picked.

## What Changes

- **A new endpoint, `GET /api/stocks/{symbol}`:** one stock's details (symbol, name, sector,
  market cap, average volume) and, for each range (1D, 1W, 1M, 1Y), the first price, the low and
  the high of the history that range would return now. About 1 KB. An unknown symbol gets the
  same 404 as the history endpoint. An addition to protocol version 1: nothing existing changes.
- **The stock page uses it instead of the list.** On open it makes two calls: the stock's
  summary and the selected range's history. Another range's history loads when its card is
  picked (then it is cached as today).
- **The cards keep their figures.** Each card's change and low to high come from the summary,
  following the live price as today. The selected card uses its loaded history instead, so it
  always matches the chart heading.
- **Facts from a cached list stay instant.** Coming from Markets, or offline, the name, sector
  and figures already in a cached stock list show at once; the page does not fetch the list.
- **Not found and failure come from the summary.** A 404 (from the summary or the history)
  shows "No stock called …"; a failed summary with nothing cached shows "Couldn't load this
  stock" with "Try again". The rules about a cached list that is older than the server go away:
  the server answers for the symbol itself.
- **Not changed:** the double calls seen in the dev server (React's StrictMode mounts a new
  screen twice in development; the production build calls once). The user chose to leave them.

## Capabilities

### New Capabilities
None.

### Modified Capabilities
- `stock-catalog`: added "One stock endpoint" and "One stock endpoint headers and errors".
- `stock-detail`: "The page subscribes to its own stock", "Offline" and "Price panel" change;
  "Stock facts", "Stock not found", "Stock list unavailable" and "Range returns" are replaced by
  "Stock facts from the summary", "Unknown stock", "Stock unavailable", "Range returns from the
  summary" and "Histories on demand".
- `navigation`: "The stock count follows the user between screens" is replaced by "The stock
  count carries over between screens": a stock outside the address's count now opens instead
  of showing "not found" (decided by the user during the build, when the clash came up).

## Impact

- Contract: `docs/api/rest.md` (the endpoint, its body, errors, cache header) and one example,
  `docs/api/examples/rest/get-api-stocks-symbol.json`. Additive.
- Server: a route in `apps/server/src/rest/routes.ts`, the summary built from the same history
  function as the history endpoint, its protocol type and tests.
- Web: `apps/web/src/market/protocol/` (the summary type and its check), a summary query, the
  stock page (facts, not found, failure, cards), unit and e2e tests, `docs/design.md`.
- Calls when a stock page opens: 5 (about 51 KB) become 2 (about 11 KB on 1D).
- Decision note 0024 (the endpoint's shape and why not the other two options). No new packages.
