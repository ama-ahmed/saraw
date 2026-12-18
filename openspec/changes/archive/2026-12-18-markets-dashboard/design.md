# Design: the Markets dashboard

## Context

The chosen design is option D on the "Stock list design options" canvas. The list holds 151 to
20,000 stocks and subscribes only to the rows on screen ±1 screen (0014, 0020); the browser
never has all prices. So every overview figure (sectors, movers, most active) must come from the
server, as breadth and rank already do (0020, 0021).

## Goals / Non-Goals

- Goals: option D's layout on desktop, its summary, sector row and filter, and its columns, at
  every list size, with the stress targets unchanged (p95 frame work under 8 ms at 20,000
  stocks, 60 updates/s, 50 % rows per tick).
- Non-goals: real volumes or market caps; a custom dropdown (the native select is accessible and
  works on phones); the summary on the stock page.

## Decisions

### 1. Scroll container on desktop, page scroll on a phone (decision note 0022)

- Desktop (640 px and wider): Markets is a column `height: 100dvh`. Every block keeps its natural
  height; the table box takes the rest (`flex: 1`, at least 220 px) with `overflow: auto` and a
  sticky header inside it. The page itself does not scroll unless the window is shorter than the
  fixed blocks plus 220 px.
- Phone: unchanged page scroll with cards; the summary stacks and the sector row scrolls
  sideways.
- `useListVirtualizer` runs TanStack Virtual's element virtualizer (`getScrollElement` = the
  table box) on desktop and the window virtualizer on a phone, the other one disabled
  (`enabled: false`). The on-screen range, the subscription window and the flash pause on fast
  scrolling read the active one.
- "The list keeps its place" stores the table box's `scrollTop` on desktop and `scrollY` on a
  phone.
- The table box is focusable (`tabindex="0"`, `role="region"`, a name) so the keyboard can
  scroll it.

### 2. Where the new data travels

| Data | Changes | Travels in | Why |
|---|---|---|---|
| `marketCap`, `averageVolume` | never (fixed per server run) | `GET /api/stocks` | Static facts belong with the list; cached and gzipped with it |
| `low`, `high`, `volume` | with the price | every quote (optional) | Same rhythm as the price; about 30 bytes more per quote |
| `spark` (32 prices over the day) | slowly | `snapshot` quotes only | A row needs it once when it appears; live quotes then move its last point |
| sectors, movers, most active | once a second | new `summary` message | Needs every stock; same pattern as `breadth` |
| order by volume | once a second | `rank` with `rankBy: "volume"` | Same as price sorting |

`summary` is opt-in per connection (`config.summary` = the list size, 0 = off), not while
paused, skipped for slow clients, like `breadth`. Shape:

```json
{ "type": "summary", "count": 151,
  "sectors": [{ "sector": "Technology", "count": 23, "advancing": 15, "declining": 7, "changePercent": 0.42 }],
  "gainers": [{ "symbol": "NVDA", "changePercent": 1.21 }],
  "losers": [{ "symbol": "TSLA", "changePercent": -0.93 }],
  "mostActive": [{ "symbol": "NVDA", "volume": 41250000, "averageVolume": 240000000 }],
  "ts": 1797517805000 }
```

`sectors` lists every sector of the first `count` stocks, sorted by `changePercent` high to low
(ties by name); `gainers` and `losers` hold up to 3 each; `mostActive` up to 5. Breadth stays its
own message (no change for old clients).

### 3. Simulation

- Market cap: real figures for the 151 real stocks (rounded, documented as approximate),
  generated ones from a seeded log-normal spread (500 M to 50 B). Average volume likewise.
- Volume: starts at 0 when the server starts; each step adds
  `averageVolume / stepsPerDay × (0.5 + 30 × |relative move|)` with a little noise, so a stock
  that moves trades more. `stepsPerDay` assumes a 6.5 h session.
- Session `low` and `high` start at the reference price and follow every cent change.
- `spark`: the existing seeded `1D` history (288 points, decision 0017) downsampled to 32, last
  point the live price, so the row's line agrees with the stock page's chart.
- Cost: the summary for 20,000 stocks is one pass over the typed arrays (sectors, top/bottom 3,
  top 5 by volume) once a second per distinct `count`, shared by connections like rank.

### 4. Web

- Summary strip: breadth gauge, top gainer and loser (from `summary.gainers[0]`,
  `summary.losers[0]`), most active (3). Sector row: tiles from `summary.sectors`, one row that
  scrolls sideways when it does not fit; full sector names, wrapping to two lines.
- A `summary` store outside React like the breadth store; the strip and the sector row read it
  with `useSyncExternalStore`, never the list.
- Columns: Symbol (and company), Sector (chip button that sets the filter), Price, Change,
  Change % (pill), Day range, 1D, Volume, Market cap, star. Row height stays 60 px. Each live
  cell reads the quote store per symbol, as today; the 1D path is rebuilt only when that row's
  quote changes.
- Sector filter: `?sector=` is not added to the address; the filter is part of the Markets view
  kept for Back, like search. Options: "All sectors", then the sectors of the loaded list, A to
  Z. Filtering applies after the order (static or ranked), with search and the watchlist view.
- Hide summary: kept in the Markets view and in `localStorage` (a preference).
- Sort keys gain `volume` (ranked by the server) and `marketCap` (static, sorted in the index).
- Header: title and stock count on the left; on the right the stats readout, the Live chip,
  "Stream settings", Pause and Hide summary. The breadth pills are gone (the gauge shows them).

### 6. Stream settings panel

- A side sheet from the right, 360 px wide (full width on a phone), on Base UI's Dialog through
  shadcn's `sheet` component, added with the pinned shadcn CLI: no new package, since
  `@base-ui/react` is installed.
- It holds Stocks, Rows per tick and Updates per second, the same controls with the same
  behaviour, each applied at once, and a short line on what each one does for a stress test.
- The opening button reads the current values, so the setup stays visible with the panel
  closed: "151 stocks · 10/s · 20 %".
- Modal: focus moves into the panel and returns to the button when it closes; Escape, the close
  button and a click outside close it. The prices keep streaming behind it.

### 5. Desktop sizes

At 1280 × 800 with the summary open, about 6 rows show; with it hidden, about 10. At 1440 × 960,
about 9 and 13. Zooming the browser to 67 % roughly doubles them.

## Packages

None.

## Risks / Trade-offs

- **Many tests scroll the window, and some use the toolbar.** e2e and perf tests that use `window.scrollTo` or the mouse
  wheel over the page must scroll the table box on desktop; tests that pick a stock count, rows per tick or updates
  per second open the settings panel first. Listed as test tasks.
- **Fewer rows on small laptops** while the summary is open: mitigated by Hide summary and by
  the table growing with the window.
- **Quote size grows by about 30 bytes** (low, high, volume): at 60 updates/s and 40 symbols,
  about 70 KB/s more. Measured in the perf run.
- **Invented figures.** Market caps and volumes are simulated; the README says so (the
  "Simulated prices" label is removed at the user's request).
