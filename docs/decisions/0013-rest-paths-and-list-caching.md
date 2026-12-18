# 0013. REST under `/api`, the stock list revalidated on every page load, CORS by hand

Status: accepted, client-error rule added by the stock detail feature · Date: 2026-12-17 · Amends 0008 (the stock list's "fresh for 1 h")

## Context
The stock list feature (OpenSpec change `stock-list`) brings the first REST call from the web
app: `GET` the list of stocks (symbol, name, sector). Three things were open:
- **Paths.** The server had `GET /health` at the root, while the Vite dev proxy forwards `/api`
  to the server unchanged (feature 1 follow-up).
- **Freshness.** Decision 0008 keeps the list in React Query, persisted 24 h and "fresh for
  1 h". But the list is not fixed: restarting the server with `STOCK_COUNT=5000` turns 151
  stocks into 5,000, and that is exactly what a reviewer does to stress the list.
- **CORS.** With `VITE_API_URL` pointing at another origin, the browser needs the server's
  permission for REST (WebSockets are not subject to CORS). `CORS_ORIGIN` was documented but
  not implemented.

## Options
- Paths: A. Everything the web app calls under `/api`, `/health` stays at the root.
  B. No prefix; the dev proxy strips `/api`.
- Freshness: A. Keep 0008 (trust the cache for 1 h). B. Show the cached list at once and
  fetch it again on every page load, made cheap with an `ETag` (`304` when unchanged).
  C. Put a universe id in the socket's `hello` and drop the cache when it changes.
- CORS: A. `@fastify/cors`. B. A few lines in an `onRequest` hook: exact origin match, `GET` only.

## Decision
Paths A, freshness B, CORS B.

## Trade-offs
| | Chosen | What we give up |
|---|---|---|
| `/api` prefix | The web app calls the same path in development and production; the dev proxy needs no rewrite | `/health` and `/api/stocks` look inconsistent; `/health` stays where load balancers expect it |
| Revalidate on load | A changed list shows up on the next page load, without waiting an hour | One request per page load (a `304` with no body when nothing changed). Changes 0008's "fresh for 1 h" to "fresh for the page session" |
| `ETag` | Revalidation costs almost nothing; the tag is a hash of the body, so it is stable across restarts and changes with the universe | The server computes the body once at start (fine: the universe is fixed for a run) |
| CORS by hand | No dependency; one rule (exact origin, `Vary: Origin`) that is easy to test | No preflight and no list of origins. Fine while the only cross-origin call is a simple `GET`; the browser adds `If-None-Match` itself, which needs no preflight |

Option C would have touched the socket contract for a REST concern, and still needed a
fetch after the change was noticed.

## When to revisit
- The web app sends a request with a body or a custom header (preflight needed), or must
  accept several origins: switch to `@fastify/cors`.
- The list grows past a few thousand rows in production: add response compression (a
  deployment concern today) and consider paging.
- A route that takes a body, or a client error that fits neither `not_found` nor
  `bad_request` (for example rate limiting): add a code within version 1.

Revisited 2026-12-18 (0020, change `live-controls`): the list now grows to 20,000 stocks, so
compression is done: `GET /api/stocks` is gzipped by hand with `node:zlib` when the request
accepts it, with one `ETag` per list size and encoding and `Vary: Accept-Encoding`. `count`
selects the list size; paging is still not needed (20,000 stocks are 127 KB gzipped). The
universe is always 20,000 and `STOCK_COUNT` sets the default list, so "restarting with
`STOCK_COUNT=5000`" still changes the default list and its tag.

## Client errors on routes with parameters (settled with the stock detail feature)
Left open after the stock list's review (the server called every client error on an existing
endpoint "body could not be parsed" and every framework error an invalid URL). Settled when the
first route with a path parameter arrived, `GET /api/stocks/{symbol}/history?range=`
(OpenSpec change `stock-detail`, user decision, 2026-12-17):

- **The path names a thing; the query and body are inputs.** A path naming something that does
  not exist (a symbol not in the universe, in any form: `NOPE`, `aapl`, 101 characters) is
  `404 not_found`. A missing or unusable query parameter, or an unreadable body on a route that
  exists, is `400 bad_request`.
- **One order:** decode the path, find the endpoint, check what the path names, the query, the
  body. The first failing check answers. So `GET /api/stocks/NOPE/history?range=2D` is a 404.
- **Messages say the cause:** "not a valid URL" only for a path that cannot be decoded; body
  errors say the body could not be read; parameter errors name the parameter.
- Handlers check their own parameters instead of Fastify's schema validation, so the order and
  the messages are ours.

Alternatives: `400` for a malformed symbol (it cannot be a symbol), and `404` only for a
well-formed unknown one. Rejected: the client would need two cases for "this stock does not
exist", and the format rule would leak into every route that takes a symbol.

## Evidence
- Size of the list, measured on the built endpoint (2026-12-17): 151 stocks 10,383 bytes (2,300
  gzipped); 5,000 stocks 386,050 bytes (31,971 gzipped at level 9). A request with the current
  `If-None-Match` answered `304`.
- The reviewer's stress path (`STOCK_COUNT=5000` after a first visit) is an end-to-end
  scenario in `openspec/changes/stock-list/specs/stock-list/` ("Server list changed").
