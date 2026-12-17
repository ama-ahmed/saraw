# 0008. Cache by kind of data; never cache live prices

Status: accepted, amended by 0013 (stock list) and 0017 (history) · Date: 2026-12-17

## Context
The prototype persisted live prices to localStorage forever, so prices from days ago could
appear as live.

## Decision
| Data | Where | Saved to disk | Fresh for |
|---|---|---|---|
| Stock list (symbol, name, sector) | React Query | Yes, 24 h | The page session: shown from cache at once, fetched again on every page load (0013) |
| Chart history 1W / 1M / 1Y | React Query | No (0017: memory only) | 5 min (1W), 15 min (1M), 1 h (1Y) |
| Chart history 1D | React Query; live prices go into the chart, never into the query (0017) | No | 60 s |
| Live prices | Quote store outside React | No | Live |
| Watchlist | localStorage, `mini-trading-app:watchlist:v1` (0018) | Yes | User data, never expires; checked when read |

The persisted cache carries the app version as a buster and a whitelist of which queries
are saved.

## Why
React Query is built for request/response data. At 10-60 updates a second, live prices
would churn its cache and trigger synchronous localStorage writes.
