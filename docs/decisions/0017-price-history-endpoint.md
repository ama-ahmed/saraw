# 0017. Price history: one point per interval, anchored at the live price, kept in memory

Status: accepted · Date: 2026-12-17 · Amends 0008 (history is no longer saved to disk)

## Context
The stock page needs a history per stock for 1D, 1W, 1M and 1Y. Prices are simulated, so the
server makes the history up. It must agree with the live price (the chart ends where the header
price is), give the same answer for the same moment, and look plausible. 0008 planned to save
1W to 1Y histories to disk. A deep link also needs the stock's name and sector.

## Options
- Shape: A. One point per interval (`ts` the interval start, the last one the interval still
  running at the live price). B. A point at the request time after the history.
- Simulation: A. A seeded random walk backward from the live price. B. A pure function of the
  absolute interval index (seeded multi-scale noise), scaled so the last point is the live
  price. C. One fine-grained path shared by all ranges.
- Client cache: A. React Query in memory, fresh as long as the server's `max-age`. B. Also saved
  to `localStorage` (0008).
- Name and sector on a deep link: A. The cached stock list. B. A new `GET /api/stocks/{symbol}`.

## Decision
Shape A, simulation B, cache A, deep link A. Cache lifetimes: 60 s (1D), 5 min (1W), 15 min (1M),
1 h (1Y), as `Cache-Control: public, max-age` and as React Query's `staleTime`.

Added at the run report (2026-12-17): the web app ignores a live quote from an earlier interval
than the chart's last point. Such a quote is older than the history (the socket is still
reconnecting), so the chart keeps the server's newer price until the next snapshot, instead of
matching the older price text above it for that moment.

## Trade-offs
| | Chosen | What we give up |
|---|---|---|
| One point per interval | Every `ts` is aligned; the web app updates the last point and adds one per interval, which suits a chart that spaces points evenly (0016) | The running interval's point moves; a chart cannot show ticks inside an interval |
| Pure function of the interval | Same answer at the same moment and on every server start; the step between two given intervals never changes as the window slides; step and band limits hold by construction; about 0.1 ms per request, no cache | The whole past scales with the live price, so it moves slightly (well under 1 %) between requests minutes apart. The four ranges do not agree with each other: the 1W chart's last day is not the 1D chart |
| Memory only | No restore checks, no `localStorage` growth (365 points per 1Y history) | Offline, a stock page has no chart until the connection is back (the name and last price still show) |
| The cached list for a deep link | No new endpoint; the list is usually cached already | A deep link without a cache downloads the whole list (2.3 KB gzipped at 151 stocks, 32 KB at 5,000) |

A random walk (simulation A) can drift out of any band and its past changes as the window
slides unless it is replayed from a fixed origin. A shared fine path (C) would make the ranges
agree but costs about 105,000 steps for a 1Y request at 5-minute resolution.

## When to revisit
- Real market data: the server would store or proxy a history, and closed market hours would
  need a time scale with gaps.
- A need for the ranges to agree (comparing 1D and 1W side by side): option C, with a cache.
- Offline use of stock pages matters: save 1W to 1Y to disk with the same restore checks as the
  list.

## Evidence
Measured 2026-12-17 on the development machine:
- Computing one history takes 23 to 26 µs for any range (`history()` under tsx, 2,000 runs
  per range), so computing on each request costs nothing worth caching on the server.
- Responses for AAPL: 1D 10.4 KB (1.5 KB gzipped), 1W 12.1 KB (2.1 KB), 1M 13.0 KB (2.3 KB),
  1Y 13.2 KB (2.7 KB). The server does not compress; a host in front of it can.
- `Cache-Control` per range as in `docs/api/rest.md`: `max-age` 60, 300, 900 and 3600.
