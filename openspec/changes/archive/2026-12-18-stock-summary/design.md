# Design: one call for a stock's details and range figures

## Context

The stock page reads its facts from the cached stock list and, since the desk layout, requests
all four histories so each range card has its figures. The user wants neither: one stock's
details should not need the list, and unpicked ranges should not load. They chose, out of three
options, a new endpoint over "selected history only" (cards lose their figures) and "keep as
is".

## Goals / Non-Goals

**Goals:** two calls when a stock page opens; the cards keep live figures; nothing slower
coming from Markets; the contract only grows.

**Non-Goals:** the dev-only StrictMode double calls (left as they are); changing the history
endpoint or the list; persisting the summary across reloads.

## Decisions

### The endpoint

`GET /api/stocks/{symbol}` returns:

```json
{
  "symbol": "AAPL",
  "name": "Apple Inc.",
  "sector": "Technology",
  "marketCap": 3480000000000,
  "averageVolume": 52000000,
  "ranges": {
    "1D": { "first": 229.80, "low": 226.09, "high": 230.30 },
    "1W": { "first": 232.11, "low": 223.88, "high": 234.58 },
    "1M": { "first": 252.97, "low": 228.24, "high": 253.04 },
    "1Y": { "first": 191.06, "low": 183.95, "high": 235.08 }
  }
}
```

- The stock fields are the list entry's, unchanged (same names, same values).
- `ranges.{range}` describes the history `GET /api/stocks/{symbol}/history?range={range}` would
  return at the same moment: `first` its first point's price, `low` and `high` its lowest and
  highest prices (the history ends at the live price, so they include it). The server builds
  them with the same history function, so they agree with the history endpoint by
  construction.
- All four ranges, always: it is the point of the call, and they cost the server a few hundred
  points of the generator.
- `Cache-Control: public, max-age=60`, the shortest history lifetime (1D), because `first`,
  `low` and `high` of 1D move every 5 minutes. Errors carry no `max-age`.
- Symbol checks and errors as for the history endpoint: a symbol not in the universe (any
  universe stock, whatever list size Markets shows) gets 404 `not_found` with "No stock with
  the symbol X". No query parameters; unknown ones are ignored, as they are elsewhere.
- CORS as every `/api` route.

Alternatives: per-range return endpoints (four calls, no gain); the figures in the list (every
list row pays for one page's need); the histories' first points only (low and high are on the
cards too).

### The web app

- `summaryQuery(symbol)`: key `['stock', symbol]`, stale after 60 s, network mode `online`,
  one retry except on 404, no refetch on focus, not persisted (the persister writes
  `['stocks']` only).
- **Facts while it loads:** the page reads any cached stock list (`getQueriesData(['stocks'])`)
  for the symbol without fetching it; found, its name, sector, market cap and average volume
  show at once. The summary's own values replace them when it arrives.
- **Not found:** the summary or the history answers 404. A cached list never decides it.
- **Failure:** the summary fails (not 404) and no cached list holds the symbol: "Couldn't load
  this stock" and "Try again" (refetches the summary). With cached facts the page stays up and
  the cards show `—`.
- **History:** only the selected range's query is enabled on open. Picking another card
  enables its query (React Query caches it as today).
- **Cards:** `rangeFigures` gets `{first, low, high}` either from the summary or, for the
  selected card when its history is loaded, from that history, so the selected card and the
  chart heading always show the same number. The live price still updates the change and
  widens the low and high.
- **Watch the order on open:** the summary and the history start together; neither waits.

## Risks / Trade-offs

- **Summary and history from different moments.** The other cards come from the summary
  fetched at open; after 5 minutes on the page the 1D card's `first` could be one interval
  old until the summary refreshes (stale after 60 s, refetched when the page is opened again).
  The difference is one 5-minute step of the simulation.
- **A new endpoint to keep.** Small and additive; the contract and both apps' types change in
  step, as the rules ask.
- **Offline:** cards show `—` unless the summary is already in memory; facts come from the
  cached list as today.

## Migration Plan

Additive. A web app from before keeps working with the new server; the new web app needs the
new server (it no longer falls back to the list for facts when the summary fails and nothing is
cached; it shows the failure).

## Open Questions

None.
