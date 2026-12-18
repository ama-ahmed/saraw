# 0020. Live controls: one 20,000-stock universe, gzip by hand, sampled batches, visible rows only

Status: accepted · Date: 2026-12-18 · Revisits 0013 (compression) and 0014 (at 20,000 stocks)

## Context
The user compared the app with tablecn's data-grid rapid demo and wants its controls (pause,
rows per tick, an always-visible stats readout, market breadth) and stock counts up to 20,000,
switchable without restarting the server (OpenSpec change `live-controls`). Before this change:

- The universe was fixed at start by `STOCK_COUNT` (1 to 5,000), and `GET /api/stocks` returned
  all of it, uncompressed, with one `ETag`.
- The simulator ran 60 steps per second and moved a random 10 % of the stocks per step (about 6
  moves per second per stock). At 60 ticks/s a batch held only about 7 % of the subscribed
  symbols, so "rows per tick 50 %" could not look different from 20 %.
- The socket had no way to pause a connection or thin out its batches.

Measured on the developer's machine (2026-12-18, scratch script against the source):

| List | JSON | gzip level 6 | gzip time |
|---|---|---|---|
| 151 | 10.4 KB | 2.3 KB | 1 ms |
| 1,000 | 76 KB | 8.0 KB | 1 ms |
| 5,000 | 386 KB | 33 KB | 2.5 ms |
| 20,000 | 1.55 MB | 127 KB | 9 ms |

Simulator at 20,000 stocks, 600 steps (10 s at 60 steps/s): 156 ms of CPU with the 10 % move
share (1.6 % of a core), 455 ms when every stock moves each step (4.6 % of a core).

## Options
1. **Universe.** A. Always 20,000; `STOCK_COUNT` becomes the size of the default list.
   B. Drop `STOCK_COUNT`, only `count`. C. `STOCK_COUNT` stays the universe size (up to 20,000)
   and `count` is a prefix of it.
2. **Compression.** A. gzip by hand with `node:zlib`, computed once per list size and cached.
   B. `@fastify/compress`.
3. **Making rows per tick visible.** A. Every stock moves at every step, in steps √10 smaller,
   so volatility per second is unchanged. B. Rows per tick also sends unchanged symbols.
   C. Leave the simulator; accept that 20 % and 50 % look alike at high tick rates.
4. **Which symbols a batch considers.** A. A random sample of ⌈P × subscribed / 100⌉ per batch.
   B. A rotating window over the subscribed symbols.
5. **What streams.** A. Visible rows ±1 screen, as today (0002, 0014). B. Every row of the
   list, as tablecn updates every row it holds in memory.

## Decision
1A, 2A, 3A, 4A and 5A: one universe of 20,000 with `STOCK_COUNT` as the default list size,
`GET /api/stocks?count=N` gzipped by hand with one `ETag` per list and encoding, every stock
moving each step, a random sample per batch, and still only the visible rows streamed. The
socket gains optional `paused`, `rowsPerTick` and `breadth` in `config` and a `breadth` message,
all within protocol version 1 (`docs/api/socket.md`).

## Trade-offs
| | Chosen | What we give up |
|---|---|---|
| 1A universe of 20,000 | No restart to test sizes; old deployments, old web builds and tests that set `STOCK_COUNT` keep their default list; one simulator | About 11 % of a core even with no client, measured on the built server (4.6 % is the step alone; see Evidence) (B breaks every deployment that sets `STOCK_COUNT`; C makes the web's 20,000 option silently show fewer). `STOCK_COUNT` now means the default list, not the universe |
| 2A gzip by hand | No package; each size compressed once (9 ms at 20,000), then served from memory; 1.55 MB becomes 127 KB | About 2 MB of cache for the last 8 sizes; our own `Accept-Encoding` reading (gzip only, no Brotli). `@fastify/compress` would compress on every request |
| One `ETag` per encoding | The gzip and plain bodies are different bytes, so their tags differ (`"<h>"` and `"<h>-gzip"`); without `count` and `Accept-Encoding` the tag is the old one | A client that switches encoding refetches the list once |
| 3A every stock moves | 60–80 % of stocks over $50 get a new cent price per step, so 50 % rows per tick really carries about half the rows | 4.6 % of a core instead of 1.6 %. Old clients (rows per tick 100) see nearly every visible row change per batch at 10 ticks/s, against about 35 % before; the web's default of 20 % brings back the old look. B would break the v1 rule that a quote is a change; C makes the control do nothing visible |
| 4A random sample | Looks like a market and like tablecn; no band sweeping down the screen | No bound on how long one row waits (20 batches on average at 5 %). The server takes an injectable random source so tests are exact |
| 5A visible rows only | The socket's cost follows the screen, not the list: at most 1,000 symbols per connection, a few dozen in practice (three screens of rows) | We do not reproduce tablecn's workload. Streaming 20,000 rows at 60 ticks/s and 50 % would be about 600,000 quotes a second (roughly 40 MB/s of JSON) parsed on the main thread to repaint the 30 rows a person can see. What 20,000 still stresses: the list data (index, sort, search), the virtualizer, subscription churn while scrolling, and the server's list and breadth work |

Breadth costs the server one pass over the first N prices per connection per second (20,000
additions at most), and nothing on the socket beyond one small message a second.

## When to revisit
- The server must run on a very small instance: cap the universe with a setting (for example
  `UNIVERSE_SIZE`), keeping `STOCK_COUNT` as the default list.
- A second large response appears, or clients ask for Brotli: switch to `@fastify/compress`.
- Someone needs to measure the browser with every row streaming (tablecn's workload): that is a
  synthetic benchmark in the browser, not a protocol change.
- Rows that stay stale too long at 5 % become a complaint: switch to a rotating window, which
  bounds the wait.

## Evidence
- Sizes, gzip times and simulator CPU: the tables above (design of `live-controls`, Context).
- 0013's measurement (2026-12-17): 5,000 stocks 386,050 bytes, 31,971 gzipped at level 9;
  level 6 gives 33 KB in 2.5 ms, so level 9 is not worth its time on the first request.
- Measured in the change's run (2026-12-18, built server and production web build):
  - gzip from the built server: `count=151` 2,288 B, `1000` 7,980 B, `5000` 33,245 B, `20000`
    126,760 B (plain 1,548,110 B).
  - CPU at 20,000 stocks with no client, whole process from `ps` over 10 s: 0.67 to 1.45 s
    before the hot loop was optimized (the 4.6 % above measured only `step()`), 0.83 to 1.07 s
    after, and 1.13 to 1.15 s in three idle runs at the end. The target was 10 % of a core; the
    user raised it to 15 % at the run report after a run at exactly 1.00 s.
  - Perf spec at 20,000 stocks, 60 ticks/s, 50 % rows per tick: p95 frame work 4.6 ms, max
    6.0 ms, no long animation frame, 59 messages a second; switching 151 to 20,000 under load
    gave no long frame.
