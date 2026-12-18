# Design

The look and the rules for every screen of the Mini Trading App. Feature 2 (the live stock list)
is the first screen and sets the rules; the stock page (feature 3, [below](#stock-page-feature-3-desk-layout-from-feature-10))
and the watchlist (feature 4, [below](#watchlist-feature-4)) follow them.

- Mockup: [design/mockup.html](design/mockup.html) (open in a browser; `?state=` picks a state:
  `live`, `loading`, `empty`, `error`, `reconnecting`, `offline`, `outdated`). Phone views side
  by side: [design/phone-board.html](design/phone-board.html). Both predate the live controls
  (feature 6) and the Markets dashboard (feature 8, design option D of the "Stock list design
  options" canvas); where they differ from the [Markets layout](#layout) below, this document
  wins.
- Screenshots: [design/screens/](design/screens/).

## Who it is for, and the job

People who invest from their phone and sometimes from a laptop: they want to see how their
stocks are doing at a glance and find one quickly. The screen's job is **scan, then find**:
a calm list where the numbers are easy to read and the live movement is visible without being
noisy. A second audience is the reviewer of this take-home, who wants to push the list hard
(up to 20,000 rows, 60 updates a second) and see that it holds up: the stream settings (stock
count, rows per tick, updates per second), Pause and the stats readout are for them. The
summary and the sector bars serve both: the whole list's picture at a glance, whatever its
size.

## Tone

Taken from Sarwa's public website, for tone only (no logo, name, colors or other brand assets):
short plain sentences, the reader addressed as "you", numbers stated plainly, risk and errors
said directly. In this app:

- Sentence case everywhere. No all-caps labels, no exclamation marks.
- Say what happened and what to do: "Couldn't load the stock list. The server didn't answer.
  Check that it's running, then try again." Errors do not apologize.
- Name things the way an investor would: "Updates per second", not "tick rate".

## Principles

1. **The numbers are the content.** Prices are the heaviest text on the screen, always in
   tabular figures, right-aligned, so a column can be read top to bottom.
2. **Color is never the only signal.** Up and down carry a sign and an icon as well as color;
   connection states carry a word as well as a dot.
3. **One place for color: the letter avatars.** Each sector has its own soft tint, which gives
   the list rhythm. Everything else is ink on white, with green and red reserved for change.
4. **Movement only where something changed.** The price flash is the only motion that is not
   started by the user, and it stops for reduced motion, while disconnected and during fast
   scrolling.
5. **Never a blank screen.** Loading shows the shape of the list; a lost connection keeps the
   last prices and says so.

## Color

| Token | Hex | Use | Contrast |
|---|---|---|---|
| `paper` | `#F5F7F8` | Page background | |
| `surface` | `#FFFFFF` | The list, inputs, chips | |
| `ink` | `#132330` | Text, prices, the stats readout values | 16.0:1 on surface |
| `ink-muted` | `#566573` | Company names, sector, labels, placeholders | 6.0:1 on surface, 5.5:1 on paper |
| `line` | `#E2E7EA` | Row dividers, card and chip borders | |
| `line-strong` | `#CDD5DA` | Input and button borders | |
| `line-outline` | `#7D8A96` | The dashed outline of the empty states (no match, empty watchlist); the previous-close tick of the day range | 3.5:1 on surface, 3.3:1 on paper |
| `accent` | `#2251B8` | Primary buttons, focus ring, selected sort, pressed sector row, most-active bars | 7.2:1 on surface |
| `gain` | `#0B7A4B` | Up: text, icon, live dot, gauge arc, sector bar (up) | 5.4:1 on surface; white on it 5.4:1 |
| `gain-tint` | `#E3F6EC` | Up flash background, Change % pill (up) | gain text on it 4.8:1, ink-muted 5.3:1 |
| `loss` | `#C23A2E` | Down: text, icon, gauge arc, sector bar (down) | 5.3:1 on surface; white on it 5.3:1 |
| `loss-tint` | `#FDECEA` | Down flash background, Change % pill (down) | loss text on it 4.7:1, ink-muted 5.2:1 |
| `warn` / `warn-tint` | `#7A4F00` / `#FFF4DB` | Reconnecting banner | 6.5:1 |
| `skeleton` | `#E9EDF0` | Loading placeholders, the most-active bars' track | |

Light theme only for now. Every text color meets WCAG AA (4.5:1) on the background it sits on,
including during a flash.

### Sector tints (letter avatars)

The letter is drawn in the deep tone on the tint; every pair is above 5.5:1.

| Sector | Tint | Letter |
|---|---|---|
| Technology | `#E4EBFB` | `#2443A0` |
| Communication Services | `#EFE6FA` | `#6531A8` |
| Consumer Discretionary | `#FCE8F0` | `#A3245C` |
| Consumer Staples | `#FFF0DD` | `#8F4F00` |
| Financials | `#E2F1F5` | `#0F5F73` |
| Health Care | `#E3F4F1` | `#116254` |
| Industrials | `#ECEEF1` | `#3D4A57` |
| Energy | `#FFF5CC` | `#7A5B00` |
| Utilities | `#E8F0E0` | `#46612A` |
| Real Estate | `#F6E9E1` | `#8A4524` |
| Materials | `#EEEAE4` | `#5E5246` |
| Any other sector | `#ECEEF1` | `#3D4A57` |

## Type

One family: the system UI font (`system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI',
Roboto, sans-serif`; SF Pro on Apple devices). Why not a web font: no download, no layout shift
while it loads, and SF Pro and Segoe UI both have proper tabular figures, which matter more on
this screen than a distinctive face. The character comes from weight and size instead.

| Role | Size / line height | Weight | Notes |
|---|---|---|---|
| Page title ("Markets") | 32/38 (phone 26/32) | 700 | Letter spacing -0.02em |
| Empty and error headings | 18/26 | 700 | |
| Body, inputs, buttons | 15/22 (buttons 14) | 400 (buttons 600) | |
| Symbol | 15/20 | 650 | |
| Price | 15/20 | 650 | Tabular figures |
| Change, change % | 15/20 (phone 13/18) | 600 | Tabular figures |
| Company name, sector, labels | 13/18 to 14/20 | 400 | `ink-muted` |
| Chips, Change % pill | 13/20 | 600 (pill 700) | Counts in tabular figures |
| Stats readout | 13/20 | labels 400 `ink-muted`, values 600 `ink` | Values in tabular figures |
| Section headings ("Sectors today") | 15/20 | 700 | Summary section headings 13/18 600 `ink-muted` |
| Summary figures (`54% up`) | 22/26 | 700 | Tabular figures |
| Sector row: name, change %, counts | 13/18, 13/18, 12/16 | 600, 700, 400 | Tabular figures |
| Volume, market cap | 14/20 | 400 | Tabular figures |
| Day range ends | 12/16 | 400 `ink-muted` | Tabular figures |

**Every number uses `font-variant-numeric: tabular-nums`** (Tailwind `tabular-nums`): prices,
changes, counts, volumes, market caps, the Stream settings button's values, the
updates-per-second and rows-per-tick buttons, the Stocks select, the stats readout, the summary
and the sector bars, so digits never jump as they change.

## Numbers

Formatters are created once at module level (`Intl.NumberFormat`, locale `en-US`).

| Value | Format | Examples |
|---|---|---|
| Price | US dollars, 2 decimals, thousands separator | `$231.04`, `$4,512.30` |
| Change | Sign, 2 decimals, no currency | `+1.24`, `−2.13`, `0.00` |
| Change % | Sign, 2 decimals, `%` without a space | `+0.54%`, `−1.29%`, `0.00%` |
| Counts | Thousands separator | `5,000 stocks`, `12 of 151 stocks` |
| Volume | Compact, 3 significant digits, no currency (`Intl` `notation: 'compact'`); below 1,000 as is | `12.4M`, `850K`, `1.21B`, `640` |
| Market cap | Compact US dollars, 3 significant digits | `$3.48T`, `$675B`, `$12.3B`, `$850M` |
| Day range ends | Price without `$`, 2 decimals | `229.12`, `4,498.70` |
| Share up (gauge) | Whole percent, then "up" | `54% up` |
| Stream settings values | Count, rate, rows per tick | `151 stocks · 10/s · 20%`, `20,000 stocks · 60/s · 50%` |
| Missing or not a finite number | Em dash | `—` |

The minus sign is the real minus `−` (U+2212), which lines up with `+` and is read as "minus"
by screen readers. Zero has no sign and no icon.

## Up and down

| Direction | Color | Icon | Sign |
|---|---|---|---|
| Up (change > 0) | `gain` | Small filled triangle pointing up | `+` |
| Down (change < 0) | `loss` | Small filled triangle pointing down | `−` |
| Unchanged | `ink-muted` | none | none |

The direction comes from `change`, and Change and Change % always agree. The price itself stays
`ink`; only its flash is tinted. Icons are decorative (`aria-hidden`): the sign carries the
meaning for screen readers.

## Letter avatars

A 36 px circle (40 px column on phone) with the first character of the symbol, 15 px bold, in the
sector's colors. Decorative (`aria-hidden`), since the symbol is written next to it.

## Layout

Markets follows design option D of the "Stock list design options" canvas (OpenSpec change
`markets-dashboard`, decision 0022): a header, a market summary and the sector bars, a filter
bar, then the table. Markets is at most 1,360 px wide, centered, with 24 px side padding (16 px
on phone), so the table's columns fit at 1280 px; the stock page is at most 1,320 px with 32 px.

**What scrolls.** On desktop (640 px and wider) Markets fills the window and only the table
scrolls: the summary, the sector bars and the filters stay in view, and the table grows and shrinks
with the window (a resize or a browser zoom changes how many rows show). On a phone the page
scrolls as a whole, so the address bar can collapse.

### Desktop (640 px and wider)

```
Markets                         fps 120 · p95 8.4 ms · cells/s 2,340 · msg/s 60  (●) Live
151 stocks    [≡ Stream settings  151 stocks · 10/s · 20%] [Pause] [⌃ Hide summary]

┌─ Breadth ──────────────┬─ Top movers ───────────────────┬─ Most active ─────────────────┐
│  ◠  54% up             │ Gainer  NVDA  NVIDIA Corp…  (▲ +1.85%) │ NVDA  ━━━━━━━━━━━━━  41.3M │
│     ▲ 82 · ▼ 61 · 8 flat│ Loser   XOM   Exxon Mobil…  (▼ −1.34%) │ AAPL  ━━━━━              12.4M │
│                        │                                │ TSLA  ━━━━                9.6M │
└────────────────────────┴────────────────────────────────┴───────────────────────────────┘
Sectors today              Average change of each sector's stocks, A to Z. Pick one to filter.
┌──────────────────────────────────────────────────────────────────────────────────────────┐
│ Communication Services  │▬     +0.16% ▲6▼4 │ Financials   ▬│      −0.18% ▲6▼9 │ Real Estate │▬▬  +0.15% ▲3▼2 │
│ Consumer Discretionary ▬│      −0.31% ▲7▼9 │ Health Care   │▬     +0.12% ▲9▼8 │ Technology  │▬▬▬ +0.42% ▲15▼7│
│ Consumer Staples        │      +0.02% ▲6▼6 │ Industrials   │      +0.03% ▲8▼7 │ Utilities  ▬│    −0.09% ▲2▼6 │
│ Energy             ▬▬▬▬│      −0.61% ▲1▼4 │ Materials     │▬     +0.08% ▲5▼3 │                               │
└──────────────────────────────────────────────────────────────────────────────────────────┘

[ All | Watchlist 3 ]  [ Search by name or symbol         ]  Sector [ All sectors  v ]  (Energy ✕)

┌────────────────────────────────────────────────────────────────────────────────────────────┐
│ Symbol ↑      Sector       Price   Change  Change %   Day range        1D     Volume  Mkt cap │ sticky
├────────────────────────────────────────────────────────────────────────────────────────────┤
│ (A) AAPL      (Technology) $231.45 ▲ +1.65 (▲ +0.72%) 229.12 ─┼──▮─ 232.08 ╱╲╱  12.4M  $3.48T ☆│ 60 px
│     Apple Inc.                                                                              │
│ (M) MSFT      (Technology) $412.10 ▼ −3.10 (▼ −0.75%) 411.35 ▮──┼─ 416.02  ╲╱╲   5.81M  $3.20T ☆│
└────────────────────────────────────────────────────────────────────────────────────────────┘
  the table box: takes the height left, at least 220 px; only it scrolls
```

- **A full-height column.** Markets is a flex column `height: 100dvh`. The header, a connection
  banner when there is one, the summary, the sector bars and the filter bar keep their natural height
  (`flex: none`), 16 px apart; the table box takes the rest (`flex: 1`, at least 220 px). The
  page itself does not scroll, unless the window is shorter than those blocks plus 220 px: then
  the page scrolls to reach the table, which stays 220 px high.
- **The table box.** `surface`, a `line` border, 16 px radius, `overflow: auto`. Its header row
  is sticky at the top of the box, not of the viewport. It is focusable (`tabindex="0"`,
  `role="region"`, named "Stock list"), so Tab reaches it and the arrow, Page Up/Down, Home and
  End keys scroll it; its focus outline is the usual 2 px `accent`.
- **Rows on screen.** At 1280 × 800 about 6 rows with the summary shown and 10 with it hidden;
  at 1440 × 960 about 9 and 13. Zooming the browser out to 67 % roughly doubles them.
- **Sideways.** The table is at least 1,180 px wide. In a narrower box it scrolls sideways inside
  the box, never the page.

#### Columns

| Column | Width | Header | Content |
|---|---|---|---|
| Symbol | 19 % | "Symbol", sorts A to Z first | 36 px letter avatar, symbol (15/20, 650) over the company name (13/18, `ink-muted`), both cut with an ellipsis. Holds the row's link |
| Sector | 12 % | "Sector", sorts A to Z first | The sector as a **chip button**: the sector's tint and letter colour (every pair above 5.5:1), 12/16 600, 24 px high, fully round, 10 px side padding, cut with an ellipsis. Pressing it sets the [sector filter](#filter-bar) to that sector. Its name is "Show only Energy". It sits above the row's link like the star, so pressing it does not open the stock page |
| Price | 9 % | "Price", right-aligned, high to low first | As before: 15/20 650, `ink`, the flash |
| Change | 8 % | "Change", right-aligned | As before: sign, triangle, `gain` or `loss` |
| Change % | 9 % | "Change %", right-aligned | A **pill**: fully round, at least 72 px wide, centered text 13/20 700. Up: `gain` on `gain-tint` (4.8:1). Down: `loss` on `loss-tint` (4.7:1). Unchanged: `ink-muted` on `muted` (5.0:1). Sign and triangle as before |
| Day range | 13 % | "Day range", not sortable | The session low, a bar, the session high: low and high as plain prices (`229.12`, 12/16, `ink-muted`, tabular figures), the bar between them 4 px high on a `line` track. On it, a **tick** at the previous close (2 × 10 px, `line-outline`) and a **marker** at the price (4 × 12 px, `ink`, 2 px radius), placed by (value − low) / (high − low). The bar is decorative (`aria-hidden`); the cell's visually hidden text reads "Day range 229.12 to 232.08" |
| 1D | 9 % | "1D", not sortable | A line of the day: 84 × 28 px SVG path through the 32 `spark` prices, scaled to their own low and high, 1.5 px stroke, round joins, in the row's direction colour (`gain`, `loss` or `ink-muted`). Its last point follows the live price. Decorative (`aria-hidden`): Change % already says the direction |
| Volume | 7 % | "Volume", right-aligned, high to low first | Shares since the session began, compact: `12.4M`, `850K`, `1.21B`; 14/20, `ink` |
| Market cap | 8 % | "Market cap", right-aligned, high to low first | Compact dollars: `$3.48T`, `$675B`, `$12.3B`, `$850M`; 14/20, `ink` |
| Star | 56 px | none visible ("Watchlist" for screen readers) | The watchlist star, as before |

- **Rows are exactly 60 px**: text never wraps (ellipsis instead), so the virtualizer can use a
  fixed size. The header row is 44 px.
- **Sortable headers** (Symbol, Sector, Price, Change, Change %, Volume, Market cap) are buttons
  with an arrow for the current direction and `aria-sort` on the header cell; the active one is
  `accent`. Symbol and Sector start A to Z; the numeric ones start high to low. Pressing the
  active header reverses it. Price, Change, Change % and Volume follow the server's `rank`, once
  a second (decision 0021); Market cap never changes and sorts in the list itself.
- **Missing values** show `—`: Day range, 1D and Volume until the row's snapshot arrives (or
  from a server that does not send them), Market cap from a server that does not send it.

### Phone (below 640 px)

```
Markets                                (●) Live
151 stocks
[ ≡ Stream settings · 151 stocks · 10/s · 20% ]   full width
[ Pause              ] [ ⌃ Hide summary       ]
  fps       p95        cells/s     msg/s
  120       8.4 ms     2,340       60
┌──────────────────────────────────────────────┐
│ Breadth   ◠  54% up                          │
│           ▲ 82 · ▼ 61 · 8 flat               │
├──────────────────────────────────────────────┤
│ Top movers                                   │
│ Gainer  NVDA                     (▲ +1.85%)  │
│ Loser   XOM                      (▼ −1.34%)  │
├──────────────────────────────────────────────┤
│ Most active                                  │
│ NVDA  ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━   41.3M  │
│ AAPL  ━━━━━━━━━━                      12.4M  │
│ TSLA  ━━━━━━━━                         9.6M  │
└──────────────────────────────────────────────┘
Sectors today
┌──────────────────────────────────────────────┐
│ Communication        │▬   +0.16%   ▲6 ▼4      │
│ Services                                      │
│ Consumer            ▬│    −0.31%   ▲7 ▼9      │
│ Discretionary                                 │
│ …  (one row per sector, A to Z, 40 px)        │
└──────────────────────────────────────────────┘
[      All      |     Watchlist  3     ]
[ Search by name or symbol                     ]
[ Symbol, A to Z  v ] [ All sectors          v ]
(Energy ✕)
┌──────────────────────────────────────────────┐
│ (A)  AAPL                     $231.45    ☆   │  68 px
│      Apple Inc.             ▲ +0.72%         │
├──────────────────────────────────────────────┤
│ (B)  BRK.B                    $458.90    ☆   │
│      Berkshire Hathaway Inc. Cl… ▼ −0.24%    │
└──────────────────────────────────────────────┘
```

- The page scrolls; nothing is pinned. One column, 12 px between lines.
- **Cards are exactly 68 px**, as before: symbol, company, price, change percent and the star.
  Sector, the day fields, volume and market cap are left out on phone; the sector filter and
  the sector bars still work.
- The summary sections stack; the sector bars take one column, A to Z, 40 px rows.
- Every control is 40 px high; Pause and Hide summary share a line, half each.
- Everything works at 375 px wide without sideways scrolling of the page.

## Parts of the screen

### Header

- **Title and count.** "Markets" (the `<h1>`), then the number of stocks: `151 stocks`, or
  `12 of 151 stocks` while a search or a sector filter is active; in the Watchlist view the
  watchlist forms (see [below](#watchlist-feature-4)).
- **On the right, left to right:** the stats readout, the connection chip, "Stream settings",
  Pause and Hide summary, 8 px apart, buttons 32 px high, bottom-aligned with the count line.
  On narrower windows the group wraps under the title, right-aligned, never scrolling sideways.
- **Connection state.** A chip with a dot and a word, announced politely (`role="status"`):

  | State | Dot | Word |
  |---|---|---|
  | `connecting` | Hollow, `ink-muted` | Connecting |
  | `live` | `gain` | Live |
  | `reconnecting` | Amber `#D08A00` | Reconnecting |
  | `offline` | `ink-muted` | Offline |

- **Stats readout.** Plain text in a `<dl>`, inline on desktop (`fps 120 · p95 8.4 ms · cells/s
  2,340 · msg/s 60`, labels `ink-muted`, values 600 `ink`), a grid of 4 equal columns on phone
  (label 13/18 above value 13/20). Four values, each over the last second and refreshed once a
  second; `—` until the first second has passed. Not focusable, no live region. It re-renders
  only itself, never the list:

  | Label | Value | Format |
  |---|---|---|
  | `fps` | Animation frames in the last second | Whole number: `120` |
  | `p95` | 95th percentile of the intervals between consecutive animation frames in the last second (what tablecn shows; not the perf test's "frame work") | One decimal and `ms`: `8.4 ms` |
  | `cells/s` | Rows updated in the last second × 3 (the live cells of a row: price, change, change %). 0 while paused | Thousands separator: `2,340` |
  | `msg/s` | Socket messages received in the last second, of any type | Whole number: `60` |

- **Stream settings.** An outline `Button` with a sliders icon, the words "Stream settings" and,
  after a `line` divider, the current values in `ink-muted` tabular figures: `151 stocks · 10/s ·
  20%` (stock count, updates per second, rows per tick). Its accessible name is "Stream
  settings, 151 stocks, 10 updates per second, 20% rows per tick". It opens the
  [stream settings panel](#stream-settings-panel) and reads the new values as soon as one
  changes. On phone it takes the full width.
- **Pause / Resume.** `Button`, outline: "Pause" with a pause icon while live; "Resume" with a
  play icon while paused, then filled `accent` with white text so the way back is easy to find.
  Fixed width (the wider of the two labels) so the header does not shift. The label says the
  state, so no `aria-pressed`. Leaving Markets resumes.
- **Hide summary / Show summary.** `Button`, outline, with a chevron (up while shown, down while
  hidden). It folds away the summary and the sector bars together, and the table takes the
  height. `aria-expanded` says the state and `aria-controls` names the folded region. The
  choice is kept in this browser (`localStorage`) and in the Markets view for Back.

### Stream settings panel

The controls a tester changes once per run live in a side panel, so the header keeps only what
they watch (the readout, Live, Pause).

```
                                     ┌───────────────────────────────┐
                                     │ Stream settings            ✕  │
  the page, dimmed,                  │ For stress tests. Changes      │
  prices still moving                │ apply at once.                 │
                                     │                                │
                                     │ Stocks                         │
                                     │ [ 151                      v ] │
                                     │ How many stocks the list holds.│
                                     │                                │
                                     │ Rows per tick                  │
                                     │ [  5%  |  20%  |  50%  ]       │
                                     │ The share of subscribed rows   │
                                     │ each update can change.        │
                                     │                                │
                                     │ Updates per second             │
                                     │ [  1  |  10  |  30  |  60  ]   │
                                     │ How often prices arrive.       │
                                     └───────────────────────────────┘
                                                360 px
```

- **A side sheet from the right**: shadcn's `Sheet` (Base UI Dialog), 360 px wide, the full
  height; full width on phone. `surface`, a `line` left border, 24 px padding, 24 px between
  sections. It slides in over 200 ms (ease-out) and out over 150 ms; for reduced motion it
  appears and goes without sliding. The overlay is `ink` at 24 % opacity. Prices keep streaming
  behind it.
- **Header.** The title "Stream settings" (18/26, 700; the dialog's name), a 40 × 40 px close
  button with an ✕ icon named "Close", and the description "For stress tests. Changes apply at
  once." (14/20, `ink-muted`; the dialog's description).
- **Sections**, each a label (14/20, 600, `ink`), the control 8 px below, and one help line
  (13/18, `ink-muted`) 6 px below that:

  | Part | Component | Look and behaviour |
  |---|---|---|
  | **Stocks** | `NativeSelect`, full width, with the visible `<label>` "Stocks" | Options `151`, `1,000`, `5,000`, `20,000` (values 151, 1000, 5000, 20000); default 151. Picking one replaces `?stocks=` in the address (removed for 151) and loads that list; search, sort and filter stay. The select shows the picked value at once, also while that list loads or if it fails. Help: "How many stocks the list holds." |
  | **Rows per tick** | `ToggleGroup`, named by its visible label "Rows per tick" | Options `5%`, `20%`, `50%`; default `20%`. Arrow keys move between options, Enter or Space selects. Kept for the tab, across screens and reconnects. Help: "The share of subscribed rows each update can change." |
  | **Updates per second** | `ToggleGroup`, named "Updates per second" | Options 1, 10, 30, 60; the selected one is the rate this connection asked for, starting at the server's default (10). Help: "How often prices arrive." |

  Every control and every option is 40 px high in the panel, on desktop too; toggle options at
  least 48 px wide. Each change applies at once, exactly as the controls did in the toolbar,
  and the Stream settings button's values follow.
- **Modal.** Opening moves focus to the Stocks select; Tab stays inside the panel. Escape, the
  close button or a press on the overlay closes it, and focus returns to "Stream settings".
  Nothing in the panel needs a "Save" or "Apply".

### Summary strip

One `surface` card with a `line` border, 16 px radius, three sections side by side (each at
least 190 px, sharing the width; on phone stacked) with 1 px `line` dividers, 14 px × 18 px
padding. Each section starts with a heading (`<h2>`, 13/18, 600, `ink-muted`). The card is a
`<section>` named "Market summary". It is not a live region, not focusable, and its updates
never re-render the list.

- **Breadth.** A semicircle gauge, 64 × 36 px, 7 px stroke with round caps: the advancing share
  in `gain` from the left, the declining share in `loss` from the right, unchanged in
  `line-strong` between them; decorative (`aria-hidden`). Beside it the share up, `54% up`
  (22/26, 700, `ink`), and under it `▲ 82 · ▼ 61 · 8 flat` (13/18; the advancing count 600
  `gain`, the declining count 600 `loss`, the rest `ink-muted`). From `breadth` (the list size,
  as the pills were). Before the first count: an empty `line` track, `— up` and
  `▲ — · ▼ — · — flat`.
- **Top movers.** Two rows, 24 px high: a label ("Gainer", "Loser"; 13/18, `ink-muted`, 52 px),
  the symbol (14/20, 700), the company name from the list (13/18, `ink-muted`, ellipsis), and at
  the end the change % as the table's pill. From `summary.gainers[0]` and `summary.losers[0]`.
  Plain text, not links. When nobody is up (or down), that row reads
  "None up" (or "None down") in `ink-muted`. Before the first summary: `—`.
- **Most active.** Three rows, 20 px high, on a grid of 52 px | bar | 56 px: the symbol (13/18,
  700), a 4 px bar on a `skeleton` track filled in `accent` to the
  share of the first row's volume (the first is full; decorative), and the volume (13/18,
  right-aligned, `12.4M`). From `summary.mostActive`, the first 3. Before the first summary: `—`.
- **Paused or offline:** every value keeps its last state. Values change at once, never
  animated.

### Sectors today

Under the summary, 16 px below it: a heading row, "Sectors today" (`<h2>`, 15/20, 700) and on the
right "Average change of each sector's stocks, A to Z. Pick one to filter the table." (13/18,
`ink-muted`; on phone under the heading), then the card 4 px below (change `sector-bars`).

- **Diverging bars** in a group named "Sectors today": a `surface` card (1 px `line` border,
  12 px radius, 2 px × 6 px padding) holding one `<button>` row per sector with
  `aria-pressed`.
- **Order:** sector name A to Z, never re-ordered by the figures; only the bars, numbers and
  counts change. The server's `summary` (best first) is re-sorted by name. Before the first
  summary, the loaded list's sectors with `—`, still pressable.
- **Columns:** the grid fills column by column (A to Z down the first column): three columns
  (4 + 4 + 3) from 1,280 px, two (6 + 5) from 1,024 px, one below; 24 px between columns. At
  1280 x 800 the card (4 rows of 22 px) is about as tall as the row of tiles it replaced,
  so the table keeps its height.
- **Inside a row** (13/18): the full sector name (600, `ink`; 158 px from 1,024 px, on a phone
  the rest of the row and up to two lines), the bar track, the average change % (700, `gain`,
  `loss` or `ink-muted`, sign, tabular figures, right-aligned) and the counts `▲12 ▼8` (12/16,
  `ink-muted`, tabular figures). Rows 22 px from 1,024 px, 40 px on a phone; 10 px between
  parts, 10 px side padding, 6 px radius.
- **Bar:** a 10 px track with a 1 px `line-strong` centre line running 4 px above and below it.
  A rise draws a `gain` bar right of the line, a fall a `loss` bar left of it, 3 px radius. Its
  length is |average| ÷ max(largest |average| shown, 0.2 %) × half the track, so the biggest
  move reaches the end and a calm day does not stretch tiny moves. Under 0.005 % no bar.
- **Never colour alone:** the change % carries its sign and the counts ▲ and ▼; the bar is
  hidden from assistive technology.
- **States:** hover `muted` background; pressed (the filter is that sector) `primary` at 10 %
  behind the row and a 2 px `primary` outline with 1 px offset; focus the usual 2 px `ring`
  outline. Pressing a row sets the filter to its sector; pressing the pressed row clears it.
- **Accessible name:** the visible name plus "…, down 0.61% on average, 1 up, 4 down" (before
  the first summary "…, no figures yet"), so it starts with what the screen shows.

### Filter bar

One line, 16 px below the sector bars (or the header when the summary is hidden), 12 px between parts;
it wraps on narrow windows.

- **All | Watchlist.** The view switch (see [Watchlist](#watchlist-feature-4)), first.
- **Search.** One input, label "Search stocks" (visually hidden), placeholder "Search by name or
  symbol", with a search icon; 36 px high on desktop, taking the width left over (at least 220 px,
  at most 384 px). Matches the symbol or the company name, ignoring case, as you type.
- **Sector.** A `NativeSelect` with the visible label "Sector" (13/18, `ink-muted`, 8 px before
  it), at least 180 px wide: "All sectors", then the sectors of the loaded list A to Z. On phone,
  without the visible label (named "Sector"), beside the sort select, half the width each.
- **The chip.** While a sector is chosen: a fully round chip in that sector's tint and letter
  colour (13/20, 600, 32 px high, 40 px on phone) with the sector's name and an ✕ icon. Pressing
  it clears the filter. Its name: "Remove sector filter Energy".
- **The count** is the header's: `12 of 151 stocks` while the search or the sector filter is
  active.
- **How the filter works.** It applies after the order (by symbol, sector, a price `rank` or
  market cap), together with the search and the Watchlist view. The Sector select, the chip,
  the sector bars and each row's sector chip all set the same filter. It is part of the Markets view
  kept for Back, like search, and not in the address. It changes no subscription beyond the rows
  shown.

### Sort

Desktop: the header buttons (see [columns](#columns)). Phone: a select named "Sort stocks" with
"Symbol, A to Z", "Symbol, Z to A", "Sector, A to Z", "Sector, Z to A", "Price, high to low",
"Price, low to high", "Change, high to low", "Change, low to high", "Change %, high to low",
"Change %, low to high", "Volume, high to low", "Volume, low to high", "Market cap, high to
low", "Market cap, low to high". Default: symbol A to Z. Stocks in the same sector keep symbol
order. Company names are found with search rather than sorted.

## States

| State | What you see | Screenshot |
|---|---|---|
| Loading the list | "Loading stocks" under the title, 8 skeleton rows (or cards) in the list's shape, `aria-busy` on the list. Skeletons pulse gently, not at all for reduced motion | `desktop-loading.png`, phone board |
| Live | Prices, the green Live chip, flashes on change | `desktop-live.png`, phone board |
| Paused | The button reads "Resume" (filled `accent`); prices, the summary and the sector bars hold still, no flashes; `cells/s` reads 0. The connection chip still says Live: the connection is up, only the stream is paused. Rows scrolled into view still get their price | |
| Loading another stock count | The first time a size is picked in the page session: the loading state in the table box; the header, the panel and the filters stay usable, and the Stocks select and the Stream settings button already show the new size. A size loaded before shows at once from memory | |
| No price yet for a row | Em dash in Price, Change, Change %, Day range, 1D and Volume, until the snapshot arrives | |
| No summary yet, or a server that sends none | `—` in the movers and most active; the sector bars show the list's sectors A to Z with `—` and still filter. The gauge works from `breadth` alone | |
| Summary hidden | Only the header, the filter bar and the table; the table box is taller. "Show summary" brings both back | |
| Sector filter with no match (for example with a search) | The "No stocks match" state as for a search; "Clear search" clears the search, the chip clears the sector | |
| No search results | "No stocks match "zzz"", "Try a symbol like AAPL or part of a company name.", button "Clear search" | `desktop-empty.png`, phone board |
| List failed to load | "Couldn't load the stock list", "The server didn't answer. Check that it's running, then try again.", primary button "Try again". The rest of the page keeps working | `desktop-error.png` |
| Reconnecting | Amber banner under the header (on desktop it takes its height from the table box): "**Reconnecting to live prices.** You're seeing the last prices received." Prices stay, flashes stop | `desktop-reconnecting.png` |
| Offline (browser) | Grey banner: "**You're offline.** Prices will update when your connection is back." Prices stay, flashes stop | phone board |
| Page out of date (server refused the version) | Grey banner: "**This page is out of date.** Reload it to keep getting prices." with a "Reload" button | `desktop-outdated.png` |
| Offline before the list ever loaded | The error state, with the offline banner above it | |

A cached list (see decision 0008) shows at once, even while offline; the live state then comes
from the connection chip, never from the list.

## Motion: the price flash

- When a row's price changes while it is on screen, its price cell gets a short background
  flash: `gain-tint` for up, `loss-tint` for down, fading to transparent over 700 ms (ease-out).
- Done with the Web Animations API on the cell element from a ref, never with React state.
  A new change restarts the animation instead of stacking.
- Skipped when `prefers-reduced-motion: reduce` is set, when the connection is not `live`, and
  while the list is scrolling fast (the table box on desktop, the page on a phone). Rows that
  scroll into view do not flash for their first value.
- Nothing else moves on its own: the summary, the sector bars (their lengths and figures; the order is fixed) and the
  1D lines change at once, without transitions. The stream settings panel slides only when the
  user opens or closes it, and not at all for reduced motion.

## Accessibility

- The desktop list is a real table (`<table>`, `<th scope="col">`). Because it is virtualized,
  the table carries `aria-rowcount` (all rows plus the header) and each rendered row its
  `aria-rowindex`. On phone the cards are a list (`<ul>`/`<li>`) with each item's text readable
  in order: symbol, company, price, change.
- Prices are not live regions: announcing 60 updates a second would make the page unusable with
  a screen reader. Neither are the stats readout, the summary and the sector bars, which
  change every second. The connection chip is the only visible live region (polite); the watchlist
  adds one visually hidden region that speaks only after the user presses a star (see below).
- Keyboard: Tab reaches "Stream settings", Pause, Hide summary, the
  sector rows, the view switch, search, the sort select (phone), Sector, the chip, the table box
  (desktop), the sort headers (desktop), then per row the row's link, its sector chip (desktop)
  and its star, and the retry buttons, in that order. In the stream settings panel: Stocks, Rows
  per tick, Updates per second (arrow keys move inside both toggle groups), the close button.
  The readout and the summary are not focusable. Focus is always visible: a 2 px `accent`
  outline with 2 px offset.
- Every control has an accessible name: "Search stocks", "Sort stocks", "Sector", "Stream
  settings, …" (with its values), "Pause" or "Resume", "Hide summary" or "Show summary",
  "Stocks", "Rows per tick" and "Updates per second" (the groups), "Close", each sector row, chip and
  option its text (see their sections), and the table box "Stock list".
- Touch targets at least 40 px high on phone: search, sort select, Sector, Stream settings,
  Pause, Hide summary, each sector row, the sector chip, both view
  options, every star, and in the panel every control, option and the close button.
- Zero serious or critical axe violations at 1280 x 800 and 375 x 812, in the live, loading,
  empty and error states, with the summary shown and hidden, and with the panel open.

## How this maps to shadcn/ui and Tailwind

Set in the web app's global stylesheet as shadcn theme variables, so shadcn components pick them
up without overrides:

| shadcn variable | Value |
|---|---|
| `--background` | paper |
| `--foreground` | ink |
| `--card`, `--popover`, `--input` background | surface |
| `--muted`, `--muted-foreground` | `#E8ECEF`, ink-muted |
| `--border`, `--input` | line, line-strong |
| `--primary`, `--primary-foreground` | accent, white |
| `--ring` | accent |
| `--destructive` | loss |
| `--radius` | 10 px (cards and the list surface 16 px, chips fully round) |

Extra variables for this app: `--gain`, `--gain-tint`, `--loss`, `--loss-tint`, `--warn`,
`--warn-tint`, and one tint/letter pair per sector. shadcn components used on this screen:
`Input`, `Button` (Stream settings, Pause / Resume, Hide summary, the sector rows and chips),
`Sheet` (the stream settings panel, added with the pinned shadcn CLI), `ToggleGroup` (updates
per second, rows per tick), `NativeSelect` (phone sort, Stocks and Sector: the OS picker),
`Badge` (chips, the Change % pill), `Skeleton`, `Alert` (banners),
`Table`. The gauge, the range bar and the 1D line are small inline SVGs, no chart
library.

## Stock page (feature 3, desk layout from feature 10)

The job: **check one stock**. Where is it now, and how did it get here? The live price leads,
the range cards answer "how did it do" for four spans at a glance, the chart shows the path,
and the live ticks show the price moving. Design G on the canvas; decision note 0023 keeps
Lightweight Charts.

### Layout

Content width at most 1,320 px, centered, 32 px side padding (16 px on phone). The page
scrolls; nothing is fixed. From 1,024 px a grid of `minmax(0, 1fr)` and 360 px, 20 px apart:

```
Desktop (1,024 px and wider)
< Markets | (A) AAPL  Apple Inc.  [Technology]                       (●) Live   ☆
──────────────────────────────────────────────────────────────────────────────────────
┌ Past day ─┐┌ Past week ┐┌ Past month ┐┌ Past year ┐   ┌ $231.04 ──────────────────┐
│ +0.84%    ││ −1.31%    ││ −9.30%     ││ +20.13%   │   │ ▲ +1.24 ▲ +0.54% since …  │
│ $226 – 230││ $224 – 235││ $229 – 253 ││ $184 – 235│   │ Day range ───────|──────  │
└───────────┘└───────────┘└────────────┘└───────────┘   │ $229.73          $230.59  │
┌ AAPL over the past day +0.84%   High and low marked ┐ │ Volume                24K │
│        High $230.64                                 │ │ Average volume        52M │
│   /\/\      ·  ·  ·  ·  ·  ·  ·  ·  ·  ·  ·  ·  ·   │ │ Previous close    $229.80 │
│ Previous close $229.80          /\/\/\/\/\  $230.35 │ │ Market cap         $3.48T │
│        \/\/\/\/\_/\/\/\/\_/                         │ └───────────────────────────┘
│              Low $226.43                            │ ┌ Live ticks   Newest first ┐
│  11 PM    2 AM    5 AM    8 AM    11 AM    2 PM     │ │ 21:14:39  ▼ $230.37 −0.01 │
│                                Chart by TradingView │ │ … nine rows               │
└─────────────────────────────────────────────────────┘ └───────────────────────────┘
```

Below 1,024 px one column, in reading order: price panel, range cards (two by two on a phone,
four across from 640 px), chart, live ticks. The DOM is in that order too; the desktop grid
places the parts with explicit columns and rows (cards: column 1, row 1; chart: column 1,
rows 2–3; panel: column 2, rows 1–2; ticks: column 2, row 3).

- **Header.** One line from 640 px, with a `line` border under it: back link "Markets"
  (40 px tap area on phone), a divider, a 36 px letter avatar, the symbol (20/28, 700), the
  company name as the page's `<h1>` (20/28, 500, `ink-muted`), the sector as an `accent` chip;
  then, at the end, the connection chip and the 40 x 40 px watchlist slot. On a phone the avatar
  and names take their own line under the back link.
- **Range cards.** The tab list named "Range" (Base UI `Tabs`, arrow keys move and select).
  Each card is a tab: the name ("Past day", "Past week", "Past month", "Past year", 12/16
  `ink-muted`), the return (20/24, 700, gain or loss color, `—` until loaded) and the low to
  high (12/16, `ink-muted`). `surface`, `line` border, 12 px radius, at least 84 px high;
  the selected card has an `accent` border on a 10 % `accent` tint. The return runs from the
  range's first price to the latest price, and the low and high take the latest price in, so
  the cards follow the live price (each card is its own leaf; a tick re-renders the four
  figures, not the page). The first, low and high come with the stock
  (`GET /api/stocks/{symbol}`); the selected card uses its loaded history, so it matches the
  chart heading. The page asks for the stock and the selected range's history when it opens,
  and for another history only when its card is picked; never for the stock list.
- **Chart section.** One `surface` card, 16 px radius and padding: the heading "AAPL over the
  past day +0.84%" (15/20, 700; the figure in the return's color, the same number as the
  selected card), "High and low marked on the line" on the right in `ink-muted`, then the
  chart and the credit.
- **Price panel.** A `surface` card, a region named "Price": the price (36/42, 700, with the
  flash), change and change percent "since previous close"; "Day range" as a 6 px track with a
  marker at the price between the quote's `low` and `high`; then rows of 13/18 with `line`
  dividers: "Volume" (the quote's), "Average volume" (the stock's), "Previous close"
  (`price − change`), "Market cap". `—` before the first quote.
- **Live ticks.** A `surface` card headed "Live ticks", "Newest first": the last nine updates of
  this stock since the page opened, each `HH:MM:SS` (24 h), ▲ or ▼ with the price in the gain
  or loss color, and the change from the update before (signed, no `$`). A new top row tints
  once as a price flash does (not under reduced motion, not when the connection is not live).
  "Waiting for the first update…" until the first. It is an ordered list, not a live region,
  and starts empty on each visit.

### The chart

- An area chart, line 2 px, in the color of the range's change: `gain`, `loss` or `ink-muted`
  when flat; the fill from that color at 16 % to transparent. It turns when the live price
  crosses the range's first point.
- High and low: a small dot on the line at the range's highest and lowest point, labeled
  "High $230.64" above and "Low $226.43" below (11/16, 600, `ink-muted`, on a `surface`
  backing). The labels are HTML over the canvas so they stay inside the chart's edges; they
  move when the live price makes a new high or low.
- On 1D only, the previous close (`price − change`) as a dashed `ink-muted` line labeled
  "Previous close $229.80" at its left end.
- Horizontal grid lines in `line`, no vertical ones. Axis text 12 px, `ink-muted`. Price scale
  on the right with the current value labeled in the line's color; prices as `$1,234.56`.
- Time labels in the browser's time zone: 1D hours ("2 PM"), 1W and 1M day and month ("Dec
  16"), 1Y month and year ("Dec 2025"). The crosshair label always gives date and time ("Tue,
  Dec 16, 2:30 PM"), on 1Y the date only ("Dec 16, 2025").
- Crosshair: dashed `ink-muted` lines and a 4 px dot on the line. No zoom and no panning: a
  swipe on a phone scrolls the page.
- The last point follows the live price (at most four times a second); nothing else redraws.

### States

| State | What you see |
|---|---|
| Stock loading, nothing cached | Skeletons in place of the name, symbol and sector; price shows `—`; the chart area loads in parallel. Opened from Markets, the name and sector show at once from the cached list |
| Stock's figures loading | Range cards active, each `—` until the stock's figures arrive (the selected one until its history loads) |
| History loading | The chart card holds a skeleton of the same height (`aria-busy`) |
| No price yet | `—` in price, change, change percent and the panel's quote figures; cards and chart show the history; live ticks wait |
| History failed | In the card: "Couldn't load the price history", "The server didn't answer. Check that it's running, then try again.", button "Try again". Price, panel, cards and ticks keep working |
| Chart code failed | In the card: "Couldn't load the chart", "Check your connection, then try again.", button "Try again" |
| Offline, no history yet | In the card: "You're offline. The chart will load when your connection is back." The offline banner shows above, as on Markets |
| Stock not found (the server answers 404 for the stock or its history; a cached list never decides it) | No price, cards, chart or ticks. Heading "No stock called NOPE", "Check the symbol, or find the stock in Markets.", primary link "Go to Markets" |
| Stock failed, nothing cached (with the stock in a cached list, the page stays up and the cards show `—`) | "Couldn't load this stock", "The server didn't answer. Check that it's running, then try again.", button "Try again" |
| Reconnecting, offline, out of date | The same banners as Markets, under the header |

**Page not found** (any other address): heading "Page not found", "There's nothing at this
address.", primary link "Go to Markets".

### Rows as links (Markets)

Every row and card opens its stock page: the whole row is the click target, the symbol and
company name form the link's text. Rows get a `paper` background on hover and the pointer
cursor; the focus outline goes around the whole row (desktop) or card (phone). The star and,
on desktop, the sector chip sit above the link: pressing them does what they say and does not
open the page.

### Accessibility

- The chart canvas is hidden from assistive technology; a visually hidden caption gives the
  range, first and last price, the change, the low and the high.
- After moving to another screen inside the app, focus goes to its `<h1>`; the tab title names
  the screen ("AAPL, Apple Inc. – Mini Trading App").
- Zero serious or critical axe violations at 1280 x 800 and 375 x 812 in the live, loading,
  history error and not-found states.

## Watchlist (feature 4)

The job: **keep the stocks you follow one tap away.** The watchlist is a view of Markets, not a
new screen: the same list, header and controls, showing only the stocks you starred.

### Layout

```
Desktop (640 px and wider)
Markets                         fps 120 · p95 8.4 ms · cells/s 2,340 · msg/s 60  (●) Live
3 stocks in your watchlist   [≡ Stream settings  151 stocks · 10/s · 20%] [Pause] [⌃ Hide summary]
  … the summary and Sectors today, as on All …
[ All | Watchlist  3 ]  [ Search by name or symbol         ]  Sector [ All sectors  v ]
┌────────────────────────────────────────────────────────────────────────────────────────────┐
│ Symbol ↑      Sector       Price   Change  Change %   Day range        1D     Volume  Mkt cap │
├────────────────────────────────────────────────────────────────────────────────────────────┤
│ (A) AAPL      (Technology) $231.45 ▲ +1.65 (▲ +0.72%) 229.12 ─┼──▮─ 232.08 ╱╲╱  12.4M  $3.48T ★│
│ (M) MSFT      (Technology) $412.10 ▼ −3.10 (▼ −0.75%) 411.35 ▮──┼─ 416.02  ╲╱╲   5.81M  $3.20T ★│
└────────────────────────────────────────────────────────────────────────────────────────────┘
```

```
Phone (below 640 px)
Markets                                (●) Live
3 stocks in your watchlist
  … stream settings, Pause, Hide summary, readout, summary and sector bars, as on All …
[      All      |     Watchlist  3     ]       full width
[ Search by name or symbol                     ]
[ Symbol, A to Z  v ] [ All sectors          v ]
┌──────────────────────────────────────────────┐
│ (A)  AAPL                     $231.45    ★   │  68 px
│      Apple Inc.             ▲ +0.72%         │
└──────────────────────────────────────────────┘
```

- **The switch.** "All" and "Watchlist" as a segmented control in the style of the old range tabs (now cards)
  (shadcn `Tabs`), the first part of the [filter bar](#filter-bar), so it reads as the list's
  control, not part of the title: `w-fit` and 36 px high on desktop, on its own line, full
  width and 40 px high on phone. "Watchlist"
  carries the count of saved stocks in 13/20 600 tabular figures, `ink-muted` (`ink` when
  selected), 6 px after the word; screen readers hear "Watchlist 3".
- **The star column (desktop).** A last column 56 px wide with no visible header (its header
  cell is named "Watchlist" for screen readers). Every other column keeps its share.
- **Summary and sector bars in the Watchlist view.** They still describe the whole list (the server
  counts the first N stocks, not the starred ones), so they stay as on All. The sector filter
  applies to the watchlist too.
- **The star on a card (phone).** At the very end of the card, after the price block, with
  4 px between. The company name gives up the width.
- **Header subtitle in the Watchlist view.** `3 stocks in your watchlist`, `1 stock in your
  watchlist`, `1 of 3 stocks in your watchlist` while searching, and `0 stocks in your
  watchlist` over the empty watchlist whatever the search text. The title stays "Markets".

### The star

- A 40 x 40 px button with a 20 px star icon (lucide `Star`, 2 px stroke) in its center, round
  hover background `muted`, the usual 2 px `accent` focus outline.
- **Off**: outlined star in `ink-muted`. **On**: star filled and stroked in `accent`. Shape and
  fill say the state as well as color; `aria-pressed` says it to assistive technology.
- Its accessible name is always "Watch AAPL"; the state is `aria-pressed`, never the name.
- On the stock page it sits in the 40 x 40 px slot at the end of the title row (kept empty while
  the stock is not known yet, and absent on "No stock called").
- No motion: the star changes at once. A press answers itself; nothing to draw attention to.

### States

| State | What you see |
|---|---|
| Watchlist with stocks | The list as on All, only the starred stocks |
| Empty watchlist | In the list area: a star icon, "Your watchlist is empty", "Press the star next to a stock to add it here.", outline button "Show all stocks" (switches to All). Shown even with search text |
| Search with no match in the watchlist | As on All: "No stocks match “zzz”" and "Clear search" |
| Storage not available | Under the switch, in the Watchlist view only, one muted line (13/18, `ink-muted`): "Your watchlist can't be saved in this browser. It lasts until you reload or close the page." No banner |
| Loading, list failed, connection banners | As on All |

A starred stock that the list does not hold (for example a generated stock while Stocks shows
151, or after a change of `STOCK_COUNT`) is not shown or counted, and stays saved for when the
list has it again.

### Removing from the Watchlist view

Pressing a star in the Watchlist view takes the row out at once. If the star had focus, focus
moves to the star of the row now in its place, or of the row above if it was the last, or to
"Show all stocks" when the watchlist is empty, or to "Clear search" when the search matches none
of the stocks left.

### Accessibility

- After each press of a star, a visually hidden polite live region says "AAPL added to your
  watchlist." or "AAPL removed from your watchlist.". Changes from another tab are not
  announced.
- Tab order on Markets: as in [Accessibility](#accessibility) above; the selected view option
  comes after the sector rows and before the search box, and per row the star comes last. The arrow keys move between "All" and "Watchlist".
- Touch targets on phone: both view options and every star at least 40 px high.
- Zero serious or critical axe violations at 1280 x 800 and 375 x 812 in the Watchlist view
  with stocks, the empty watchlist and the stock page with its star.

## Not in this design yet

Dark theme.
