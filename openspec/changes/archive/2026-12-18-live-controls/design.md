# Design

## Context

- **Universe today.** `buildUniverse(count)` builds the real stocks (151) and then generated
  ones (`Z` + four letters, `Generated Holdings Z…`, seeded), up to `STOCK_COUNT` (1 to 5,000).
  Stock *k* is already the same whatever the count, so any list is a prefix of the largest.
  The universe is fixed for a run; `GET /api/stocks` returns all of it, with a body and `ETag`
  computed once.
- **Simulator today.** 60 steps per second; each step moves a random 10 % of the stocks by a
  uniform push of ±0.05 % plus a small pull to the reference price. About 6 moves per second per
  stock. At 60 ticks/s a batch therefore holds only about 7 % of the subscribed symbols: a
  "rows per tick 50 %" setting could not show anything different from 20 %.
- **Connection today.** Per connection: subscriptions (index → version last sent), tick rate,
  `seq`, a flush timer at `1000 / tickRate` and the heartbeat timer. Each flush sends every
  subscribed symbol whose version rose.
- **Web today.** `useStocks()` is one React Query (`['stocks']`), persisted to `localStorage`
  with the async persister. The toolbar holds search, sort (phone), updates per second and a
  "Stats" toggle for a floating panel (fps, messages/s, rows updated/s; choice in
  `sessionStorage`). The list subscribes the visible rows ±1 screen (0014); the quote store is
  outside React (rule 6).
- **Measured on this machine (2026-12-18, scratch script against the current source):**

  | List | JSON | gzip level 6 | gzip time |
  |---|---|---|---|
  | 151 | 10.4 KB | 2.3 KB | 1 ms |
  | 1,000 | 76 KB | 8.0 KB | 1 ms |
  | 5,000 | 386 KB | 33 KB | 2.5 ms |
  | 20,000 | 1.55 MB | 127 KB | 9 ms |

  Simulator, 20,000 stocks, 600 steps (10 s at 60 steps/s): 156 ms with today's 10 % move share
  (1.6 % of a core), 455 ms when every stock moves each step (4.6 % of a core).

## Goals / Non-Goals

**Goals:**
- tablecn's rapid-demo controls (pause, rows per tick, stats, breadth) on our socket model.
- 151 / 1,000 / 5,000 / 20,000 stocks switchable at runtime and shareable by address.
- Old web builds and old servers keep working against the new other side (protocol stays 1).
- Same quality targets at 20,000 stocks, 60 ticks/s, 50 % rows per tick.

**Non-Goals:**
- Streaming every row of the list (tablecn's in-memory workload). We stream the visible rows
  ±1 screen only (0002, 0014); see decision 4.
- Paging or server-side search of the list. 20,000 rows still fit in one compressed response.
- A per-client universe or synthetic load generated in the browser.
- Keeping pause, rows per tick or tick rate in the address (only the stock count is shared).

## Decisions

### 1. One universe of 20,000; `STOCK_COUNT` becomes the default list size

The server always builds and simulates 20,000 stocks. `STOCK_COUNT` (now 1 to 20,000, default
151) is the size of the list a `GET /api/stocks` without `count` returns, so today's deployments,
old web builds and the "server list changed" test behave exactly as before. The socket accepts
every symbol of the 20,000, whatever list the client fetched.

| Option | For | Against |
|---|---|---|
| **A. Universe fixed at 20,000, `STOCK_COUNT` = default list size (chosen)** | Works alongside today's setting; no restart to test sizes; one simulator | 4.6 % of a core even with one client (measured); `STOCK_COUNT` changes meaning slightly (list size, not universe) |
| B. Remove `STOCK_COUNT`, `count` only | One setting less | Breaks every deployment and test that sets it; old web builds get a different list |
| C. `STOCK_COUNT` stays the universe size (up to 20,000), `count` a prefix of it | Small hosts can simulate fewer stocks | The web's 20,000 option silently shows fewer; two knobs for one idea |

C's "small host" case is not real here (4.6 % of a core). Revisit if the server must run on a
very small instance: then `UNIVERSE_SIZE` could cap the 20,000.

The spec's limit "the stock list symbols are exactly the socket's symbols" becomes "every
listed symbol can be subscribed; the socket accepts the whole universe". No client can observe
a difference except that a symbol outside its list is no longer `unknown_symbol`.

### 2. `GET /api/stocks?count=N`, one `ETag` per list, gzip by hand

- `count`: decimal integer 1 to 20,000, no sign, leading zeros, spaces or decimal point, at most
  once; else `400 bad_request` naming `count` (0013's rule: a query parameter is an input).
  Without `count`: the `STOCK_COUNT` list, as today.
- The server computes a list's body, `ETag` and gzip on first request and keeps them in a small
  cache (the last 8 sizes; the web only asks for 4). At most about 2 MB of memory.
- **gzip with `node:zlib`, no package.** When `Accept-Encoding` lists `gzip` (q not 0) the body
  is the cached gzip with `Content-Encoding: gzip`; every list response has
  `Vary: Accept-Encoding`. 20,000 stocks go from 1.55 MB to 127 KB. Level 6: level 9 saves
  little and costs more time on the first request.
  - Alternative `@fastify/compress`: a new package for one route, and it compresses on every
    request instead of once. Rejected; revisit when a second large response appears.
- **ETag per encoding.** The gzip and the plain body are different bytes, so they get different
  strong tags (the gzip tag is the plain tag with a `-gzip` suffix inside the quotes). A
  `304` is sent when `If-None-Match` holds the tag of the representation the request would get.
  The exact form is fixed in the contract (`docs/api/rest.md`, "Entity tags"): `"<h>"` with *h*
  the first 16 hex digits of the SHA-256 of the uncompressed body (today's tag), and `"<h>-gzip"`;
  clients still treat tags as opaque. gzip is chosen when an `Accept-Encoding` entry is `gzip`
  with no `q` or a `q` other than 0 (`*` and `x-gzip` do not count). With `CORS_ORIGIN` set the
  list's header is `Vary: Origin, Accept-Encoding`.

### 3. Every stock moves every step, in smaller steps

The simulator moves every stock at each of its 60 steps per second instead of a random 10 %.
To keep each price's volatility per second the same (about 0.07 %), the push shrinks by √10
(±0.05 % → ±0.0158 %) and the pull per move by 10. Then about 60–80 % of stocks priced over
$50 get a new cent price at each step, so at 60 ticks/s a batch can really carry 50 % of the
subscribed rows. Cheap stocks (under $10) still change less often; the stats readout shows the
real number.

- Cost: 4.6 % of a core at 20,000 (measured), against 1.6 % before. The spec first capped it at 10 %; the built server measured 7–14.5 % before the hot loop was optimized and 0.83–1.07 s per 10 s after, so the user raised the cap to 15 % at the run report.
- Alternative: rows per tick also forces unchanged symbols into batches. Rejected: it breaks
  the v1 rule that a `quotes` entry means a changed price.
- Alternative: leave the simulator and accept that 20 % and 50 % look alike at high tick rates.
  Rejected: the control would do nothing visible.
- Side effect: a connection with the default settings (rows per tick 100) at 10 ticks/s now gets
  nearly every visible row in every batch, against about 35 % today. The web app's default of
  20 % brings it back near today's look.

### 4. Visible rows only, unlike tablecn (decision note 0020)

tablecn updates rows that already sit in browser memory: no network, no parsing, and the grid
renders only what is on screen anyway. We get prices over a socket. Streaming all 20,000 rows at
60 ticks/s and 50 % would mean about 600,000 quotes per second (roughly 40 MB/s of JSON) parsed
on the main thread to repaint the 30 rows a person can see. We keep 0002/0014: the list
subscribes the visible rows ±1 screen (at most 1,000 symbols per connection anyway), so the
socket's cost depends on the screen, not the list. The README states this, and the stats
readout's cells/s counts the cells we really repaint. What the size setting still stresses on
the client: the list data (20,000 rows to index, sort and search), the virtualizer, scroll
subscription churn, and the server's list and breadth work.

### 5. Socket protocol v1 additions (only adds)

| Message | Change |
|---|---|
| `config` (client → server) | Optional `paused` (boolean), `rowsPerTick` (integer 1–100, percent), `breadth` (integer 0–20,000; 0 = off). `tickRate` stays **required**, so an older server still accepts every `config` the new web app sends (it ignores the unknown fields). All fields of a `config` are checked first; one bad field refuses the whole message (`invalid_message`). Missing optional fields leave the setting as it was |
| `breadth` (new, server → client) | `{ type, count, advancing, declining, unchanged, ts }`: how many of the first `count` stocks have `change` above, below or at 0. First one within 1 s of the `config` that set it, then every 1,000 ms. Not sent while paused or with `breadth` 0 |
| `hello` | Unchanged. New connections start not paused, `rowsPerTick` 100, `breadth` 0, so an old client sees exactly today's behaviour |
| `quotes` | Unchanged shape. With `rowsPerTick` P, each batch considers ⌈P × subscribed / 100⌉ subscribed symbols drawn at random without replacement (an injectable random source for tests), and sends those whose price changed since last sent; the others keep their pending change. Expected wait for a given row at 5 % is 20 batches: that is what tablecn's 5 % means too |
| Pause | No `quotes`, no `breadth`. `subscribe` still gets its `snapshot` (scrolling while paused shows prices). Heartbeats and errors continue. `seq` counts sent messages, so it continues without a gap after a resume |

Names (`rowsPerTick`, `breadth`, the message fields) are kept as above; the contract is
`docs/api/socket.md`. Details it fixes beyond this table: a `config` that changes `breadth` (or a
resume) restarts the 1 s / 1,000 ms schedule, one that leaves it as it is does not; a `breadth`
that falls due while the connection is over the slow-client threshold is skipped, like a
`quotes` batch; `breadth` counts by the `change` a quote would carry (above, below or exactly
0); and since a `breadth` already on the way can arrive after the client changed or turned off
its setting, the client ignores a `breadth` whose `count` is not the value it last asked for.

Random sample vs rotating window: a rotating window gives a bounded wait per row but paints a
visible band moving down the screen; random looks like tablecn and like a market. Chosen:
random.

Breadth cost: one pass over the first N cents values per connection per second (20,000 adds),
or cached per N per second when several connections ask for the same N. Negligible next to the
simulator.

### 6. REST change summary

| Endpoint | Change |
|---|---|
| `GET /api/stocks` | Adds `count`, gzip with `Vary: Accept-Encoding`, one `ETag` per list and encoding. Without `count` and without `Accept-Encoding`: byte-for-byte today's answer |
| `GET /api/stocks/{symbol}/history` | Unchanged; it already accepts every universe symbol, now 20,000 |

Protocol version stays 1. `docs/api/README.md`'s settings table: `STOCK_COUNT` 1 to 20,000,
meaning the default list size.

### 7. Web: one stream-settings object in the market client

The market client (`market/market.tsx`, `marketSocket.ts`) keeps `{ tickRate, paused,
rowsPerTick, breadth }`. Every change sends one `config` with all four (coalesced within a
microtask, so the Markets screen's mount sends one message), and the same after each `hello`
when any differs from the connection defaults. The latest `breadth` lives in a small store next
to the quote store (`useSyncExternalStore`), read only by the pills.

- Markets sets `breadth` to the list size on mount and when the size changes, and sets
  `breadth: 0, paused: false` on unmount, so a stock page is never frozen and the server does no
  breadth work for it.
- Rows per tick default 20 (tablecn's default), kept for the tab like the tick rate.

### 8. Web: the stock count in the address and the list query per size

- `?stocks=` read like `?view=` (`readView`): valid values 151, 1000, 5000, 20000; anything else
  removed with `replace`. Picking a size replaces the history entry (as the view switch does).
- `stocksQuery(count)` with key `['stocks', count]`, URL `…/api/stocks?count=N`. Only
  `['stocks', 151]` is persisted (`shouldDehydrateQuery`); a 1.5 MB `JSON.stringify` into
  `localStorage` would block the main thread for tens of ms and approach the 5 MB quota. Other
  sizes stay in memory with the session's `gcTime`. The cache buster changes so a cache stored
  under the old `['stocks']` key is ignored.
- Search, sort and scroll position stay when the size changes; the list shows its loading state
  only when the new size has never loaded in this session.
- Links from rows and back to Markets carry `stocks` when it is not the default
  (`navigation` spec). The stock page resolves its stock in the list of that size.
- Watchlist: unchanged rule (0018): saved symbols outside the list are hidden and kept.

### 9. Web: toolbar layout and the stats readout

Desktop (≥ 640 px), two rows:

```
[ Search by name or symbol ]  Stocks [151 v]  [Pause]  Rows per tick [5%|20%|50%]  Updates per second [1|10|30|60]
▲ 812 advancing  ▼ 640 declining                          fps 120 · p95 8.4 ms · cells/s 2,340 · msg/s 60
```

Phone (375 px): search; then sort and Stocks side by side; Pause; Rows per tick (a line each, decided at the run report); Updates per
second; then the readout as a 4-column grid and the pills. Controls 40 px high on a phone.
Existing components only: `NativeSelect` for Stocks, `Button` for Pause (label switches
"Pause"/"Resume", `aria-pressed` not used since the label already says it), `ToggleGroup` for
rows per tick, `Badge` for the pills. `docs/design.md` gets the new toolbar diagrams.

Readout definitions (each over the last 1 s, refreshed once a second, one small component that
owns its `requestAnimationFrame` loop and re-renders only itself):

- **fps**: animation frames in the last second.
- **p95 frame time**: 95th percentile of the intervals between consecutive animation frames, one
  decimal, in ms. This is what tablecn shows; it differs from the perf spec's "frame work"
  (time spent in a frame), which needs Long Animation Frames and stays in the e2e test.
- **cells/s**: rows updated per second (the existing activity counter) × 3 live cells (price,
  change, change %).
- **messages/s**: socket messages per second (existing counter).

No `aria-live` on the readout or pills: a value changing every second would flood a screen
reader. The "Stats" toggle, `StatsPanel` and `statsStorage` are removed.

### 10. Perf spec at 20,000

`e2e/perf/stress.spec.ts` opens `/?stocks=20000` on the production build, picks 60 updates per
second and 50 % rows per tick, and keeps the same measurement (5 s still, 5 s scrolling, p95
frame work < 8 ms, no LoAF > 50 ms, ≥ 50 messages/s). The 5,000 run stays as a second case so
the numbers compare with the earlier sessions. A size switch 151 → 20,000 under load records the
longest frame (target < 200 ms: parsing and indexing 20,000 rows happens once). The first-JS
size check stays (≤ 200 KB, now 188.6 KB); the new controls use components already in the main
chunk, so the growth should be a few KB. Hand FPS at 110+ on the user's 120 Hz Mac stays pending
for the user.

## Packages

None. Server gzip uses `node:zlib`; the web controls use shadcn components already in
`apps/web/src/components/ui/`.

## Risks / Trade-offs

- **[Simulator change alters the look at defaults]** Old clients (rows per tick 100) see more
  rows flash per batch. → The web default of 20 % keeps today's look; documented in the README.
- **[Server CPU is spent even when nobody asks for 20,000]** About 3 points of a core more than
  today. → Measured, capped at 15 % in the spec (raised from 10 % at the run report); revisit with a universe cap if needed.
- **[Random sampling can leave a row stale]** At 5 % a row waits 20 batches on average, longer
  sometimes. → It is the meaning of the setting; tests check every symbol appears within 5 s at
  60 ticks/s.
- **[Switching to 20,000 blocks the main thread once]** JSON parse + validation + index of
  20,000 rows. → Measured in the perf spec (< 200 ms long frame); if over, validate in chunks or
  defer the index with `startTransition`.
- **[Breadth counts stocks the user cannot see]** That is the point of breadth; it costs the
  server one pass per second, not the socket.
- **[ETag per encoding]** A proxy that strips `Accept-Encoding` gets the plain tag; still
  correct, just a bigger body.
- **[Old web build + new server]** It never sends the new fields and gets today's behaviour
  (with the busier simulator). **New web build + old server:** `config` still carries
  `tickRate`, so it is accepted; pause and rows per tick do nothing and the pills show `—`.
