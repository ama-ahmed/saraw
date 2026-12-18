# 0022. Markets dashboard: only the table scrolls on desktop; each new datum travels with its rhythm

Status: accepted · Date: 2026-12-18 · Revisits 0014 (what "one screen" means) and 0015 (the
scroll position kept for Back)

## Context
The user chose design option D for Markets (OpenSpec change `markets-dashboard`): a summary
strip, a row of sector tiles and a filter bar above the table, and more columns per row (day
range, a 1D line, volume, market cap). Two choices follow.

**(a) What scrolls.** Today the whole page scrolls and the list uses TanStack Virtual's window
virtualizer. With a summary and tiles above it, scrolling the page pushes them out of view, and
the user asked for "the table itself scrollable, not the whole page", growing and shrinking
with the window when it is resized or zoomed. On a phone the page scroll lets the address bar
collapse and is what thumbs expect (decision in `design.md`, "Layout").

**(b) Where the new data travels.** The list holds 151 to 20,000 stocks and subscribes only to
the rows on screen ±1 screen (0014, 0020), so the browser never has all prices. Every overview
figure must come from the server, as `breadth` and `rank` already do (0020, 0021). The new data
changes at very different rates.

## Options
(a) What scrolls:
- A. The whole page, as today, header row sticky to the viewport.
- B. An element scroll box everywhere, phone included.
- C. An element scroll box on desktop (640 px and wider), the page on a phone.

(b) Where the data travels: each datum alone on the path that matches how often it changes
(below), or everything in one new periodic message, or everything in quotes.

## Decision
(a) C: on desktop Markets is a `100dvh` column and the table box takes the height left (at
least 220 px), scrolling inside with its header pinned; `useListVirtualizer` runs the element
virtualizer there and the window virtualizer on a phone, one of them disabled. (b) Each datum
travels with its own rhythm:

| Data | Changes | Travels in | Why |
|---|---|---|---|
| `marketCap`, `averageVolume` | never (fixed per server run) | `GET /api/stocks` | Static facts belong with the list; cached and gzipped with it |
| `low`, `high`, `volume` | with the price | every quote (optional fields) | Same rhythm as the price; about 40 bytes more per quote |
| `spark` (32 prices over the day) | slowly | `snapshot` quotes only | A row needs it once when it appears; live quotes then move its last point |
| sectors, movers, most active | once a second | new `summary` message, opt-in (`config.summary`) | Needs every stock; same pattern and timing as `breadth` |
| order by volume | once a second | `rank` with `rankBy: "volume"` | Same as price sorting (0021) |

## Trade-offs
| | A. Page scrolls | B. Box everywhere | **C. Box on desktop, page on phone** |
|---|---|---|---|
| Summary and filters while scrolling (desktop) | Scroll away | Stay | Stay |
| Table follows window height and zoom | No: the page grows | Yes | Yes (desktop) |
| Phone address bar collapses, native momentum | Yes | No: a nested scroller, and the summary eats a small screen for good | Yes |
| Virtualizer code | One (window) | One (element) | Both, one disabled per layout; the on-screen range, subscription window, flash pause and scroll restore read the active one |
| Tests that scroll | Unchanged | All change | Desktop ones scroll the table box; phone ones unchanged |
| Keyboard | Page keys scroll the page | The box must be focusable | The box is focusable (`tabindex="0"`, `role="region"`, a name) on desktop |

What we give up with C: two scroll paths to keep correct and test, a focus stop for the table
box, and fewer rows on small laptops while the summary is open (about 6 at 1280 × 800; Hide
summary gives about 10). Below 220 px of room the page scrolls again, so a very short window
still works.

For (b): quotes grow by about 40 bytes (about 100 KB/s more at 60 updates/s and 40 symbols), a
snapshot by about 230 bytes per symbol for `spark`, and the server computes one more figure
once a second (one pass over the typed arrays, shared by connections asking for the same
`count`). One `summary` message instead of folding breadth into it keeps `breadth` unchanged for
old clients. Putting `spark` in every quote would cost about 230 bytes × every update for
values that barely move; fetching `GET …/history?range=1D` per row would cost one request per
row scrolled into view.

## When to revisit
- If phone users ask for the summary to stay visible while scrolling (then B on a phone, or a
  collapsing summary).
- If the browser's own scroll anchoring or a new TanStack Virtual version makes one virtualizer
  serve both layouts.
- If the quote's extra bytes show in the perf run (then send `low`/`high` only when they change).

## Evidence
To be measured in the build: rows on screen at 1280 × 800 and 1440 × 960 with the summary open
and hidden; p95 frame work at 20,000 stocks, 60 updates/s, 50 % with the new columns (target
under 8 ms); the server's `summary` time at 20,000 stocks (target under 10 ms); the message
sizes above.
